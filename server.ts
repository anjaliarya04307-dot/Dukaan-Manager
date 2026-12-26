import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const distDir = path.resolve(__dirname, 'dist');
const distIndexFile = path.join(distDir, 'index.html');
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' && fs.existsSync(distIndexFile));

function loadFirebaseProjectId(): string {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: unknown };
    return typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
  lastFetchMs: number;
}

interface AuthenticatedRequest extends Request {
  authUid?: string;
}

let certCache: CertCache = {
  certs: {},
  expiresAtMs: 0,
  lastFetchMs: 0,
};

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  const hasCached = Object.keys(certCache.certs).length > 0;
  if (!forceRefresh && hasCached && now < certCache.expiresAtMs) {
    return certCache.certs;
  }
  // Avoid hammering Google's cert endpoint on repeated invalid kid values.
  if (forceRefresh && hasCached && now - certCache.lastFetchMs < 30_000) {
    return certCache.certs;
  }

  const res = await fetch(FIREBASE_CERTS_URL, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) {
    if (hasCached) return certCache.certs;
    throw new Error('Failed to fetch Firebase public certificates.');
  }

  const data = (await res.json()) as Record<string, unknown>;
  const certs: Record<string, string> = {};
  for (const [kid, pem] of Object.entries(data)) {
    if (typeof pem === 'string' && pem.includes('BEGIN CERTIFICATE')) {
      certs[kid] = pem;
    }
  }
  if (Object.keys(certs).length === 0) {
    throw new Error('No valid Firebase certificates received.');
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(21_600, Math.max(300, Number(maxAgeMatch[1]))) : 3_600;
  certCache = {
    certs,
    expiresAtMs: now + maxAgeSec * 1_000,
    lastFetchMs: now,
  };
  return certs;
}

async function verifyFirebaseIdToken(token: string): Promise<{ uid: string }> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('AUTH_NOT_CONFIGURED');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('INVALID_TOKEN');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: unknown; kid?: unknown };
  let payload: {
    aud?: unknown;
    iss?: unknown;
    sub?: unknown;
    exp?: unknown;
    iat?: unknown;
    auth_time?: unknown;
  };

  try {
    header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as typeof header;
    payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as typeof payload;
  } catch {
    throw new Error('INVALID_TOKEN');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    throw new Error('INVALID_TOKEN');
  }

  const nowSec = Math.floor(Date.now() / 1_000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== expectedIssuer ||
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    payload.sub.length > 128 ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 60 ||
    (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 60)
  ) {
    throw new Error('INVALID_TOKEN');
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('INVALID_TOKEN');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValid = verifier.verify(certPem, decodeBase64Url(sigB64));
  if (!isValid) {
    throw new Error('INVALID_TOKEN');
  }

  return { uid: payload.sub };
}

interface RateBucket {
  count: number;
  resetAtMs: number;
}

const MAX_RATE_BUCKETS = 5_000;

function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyFn: (req: AuthenticatedRequest) => string;
  message: string;
}) {
  const buckets = new Map<string, RateBucket>();

  function pruneExpired(now: number) {
    if (buckets.size < MAX_RATE_BUCKETS) return;
    for (const [k, bucket] of buckets) {
      if (now >= bucket.resetAtMs) {
        buckets.delete(k);
      }
    }
    if (buckets.size >= MAX_RATE_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }
  }

  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const now = Date.now();
    pruneExpired(now);
    const key = options.keyFn(req);
    const existing = buckets.get(key);

    if (!existing || now >= existing.resetAtMs) {
      buckets.set(key, { count: 1, resetAtMs: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAtMs - now) / 1_000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: options.message });
      return;
    }

    existing.count += 1;
    next();
  };
}

function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      code: 'AUTH_MISSING',
      error: 'Please sign in to use the AI Assistant.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      code: 'AUTH_MISSING',
      error: 'Please sign in to use the AI Assistant.',
    });
    return;
  }

  try {
    const verified = await verifyFirebaseIdToken(token);
    req.authUid = verified.uid;
    next();
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'AUTH_NOT_CONFIGURED') {
      res.status(503).json({
        code: 'AUTH_UNAVAILABLE',
        error: 'Authentication verification is unavailable right now.',
      });
      return;
    }
    if (code === 'INVALID_TOKEN') {
      res.status(401).json({
        code: 'AUTH_INVALID',
        error: 'Session expired or invalid. Please sign in again.',
      });
      return;
    }
    console.error(
      'Firebase token verification error:',
      err instanceof Error ? err.message : 'Unknown verification error'
    );
    res.status(503).json({
      code: 'AUTH_UNAVAILABLE',
      error: 'Unable to verify sign-in right now. Please try again.',
    });
  }
}

const assistantIpGuard = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  keyFn: (req) => `ip:${getClientIp(req)}`,
  message: 'Too many requests from this network. Please wait a moment and try again.',
});

const chatUserRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyFn: (req) => `chat:u:${req.authUid || getClientIp(req)}`,
  message: 'You are sending questions too quickly. Please wait a moment and try again.',
});

const chatIpRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 40,
  keyFn: (req) => `chat:ip:${getClientIp(req)}`,
  message: 'Too many assistant requests from this network. Please wait a moment.',
});

const ttsUserRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyFn: (req) => `tts:u:${req.authUid || getClientIp(req)}`,
  message: 'Voice synthesis limit reached briefly. Please wait a moment and try again.',
});

const ttsIpRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  keyFn: (req) => `tts:ip:${getClientIp(req)}`,
  message: 'Too many voice requests from this network. Please wait a moment.',
});

const dateParseUserRateLimit = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyFn: (req) => `dateparse:u:${req.authUid || getClientIp(req)}`,
  message: 'Too many date lookup requests. Please wait a moment.',
});

// Shared Gemini client for text/JSON interactions
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client for Gemini 3.8 TTS
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

type AssistantLanguage = 'en' | 'hi' | 'hinglish';

interface ChatMessageInput {
  role: 'user' | 'assistant';
  text: string;
}

interface AssistantAction {
  type: 'none' | 'prepare_bill';
  productName?: string;
  quantity?: number;
  customerName?: string;
  summary?: string;
}

interface AssistantChatResponse {
  reply: string;
  action: AssistantAction;
}

function getApiErrorStatus(err: unknown): number {
  if (err && typeof err === 'object') {
    const rec = err as { status?: number; code?: number; statusCode?: number };
    const candidate = rec.status ?? rec.statusCode ?? rec.code;
    if (typeof candidate === 'number' && candidate >= 400 && candidate < 600) {
      return candidate;
    }
  }
  return 500;
}

function isUpstreamAuthError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : '';
  const status = getApiErrorStatus(err);
  return (
    status === 401 ||
    raw.includes('UNAUTHENTICATED') ||
    raw.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('API key not valid')
  );
}

function getApiErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : fallback;
  const status = getApiErrorStatus(err);
  if (isUpstreamAuthError(err)) {
    return 'AI service authentication failed. Please verify GEMINI_API_KEY in Settings > Secrets.';
  }
  if (raw.includes('PERMISSION_DENIED') || status === 403) {
    return 'Gemini API key is missing or invalid. Please check the Settings > Secrets panel.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return 'Gemini API quota reached. Please check your plan or try again shortly in Settings > Secrets.';
  }
  if (IS_PROD && status >= 500) {
    return fallback;
  }
  return raw || fallback;
}

const CHAT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Concise, friendly, voice-ready answer grounded strictly in the provided shop data.',
    },
    action: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['none', 'prepare_bill'],
        },
        productName: { type: 'string' },
        quantity: { type: 'number' },
        customerName: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['type'],
    },
  },
  required: ['reply', 'action'],
};

const FAST_CHAT_MODEL = 'gemini-3.5-flash-lite';
const UPSTREAM_CHAT_TIMEOUT_MS = 15_000;
const UPSTREAM_TTS_TIMEOUT_MS = 8_500;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error(message) as Error & { status?: number; code?: string };
      err.status = 504;
      err.code = 'AI_TIMEOUT';
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

const DATE_PARSE_SCHEMA = {
  type: 'object',
  properties: {
    isDateQuery: { type: 'boolean' },
    reportType: {
      type: 'string',
      enum: ['single', 'daily', 'weekly', 'monthly', 'yearly', 'range', 'comparison', 'none'],
    },
    needsInventoryContext: { type: 'boolean' },
    periods: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          startDate: { type: 'string', description: 'YYYY-MM-DD in Asia/Kolkata timezone' },
          endDate: { type: 'string', description: 'YYYY-MM-DD in Asia/Kolkata timezone' },
        },
        required: ['label', 'startDate', 'endDate'],
      },
    },
  },
  required: ['isDateQuery', 'reportType', 'needsInventoryContext', 'periods'],
};

const UPSTREAM_DATE_PARSE_TIMEOUT_MS = 6_000;

function isValidIsoDateStr(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, mo - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === mo - 1 &&
    check.getUTCDate() === d
  );
}

const SHOP_QUERY_REGEX =
  /\b(sale|sales|bikri|bech|bill|bills|invoice|banao|prepare|order|orders|transaction|transactions|stock|inventory|product|products|item|items|price|rate|cost|mrp|qty|quantity|low|khatam|udhaar|udhar|due|dues|pending|balance|baaki|baki|khata|customer|customers|grahak|debtor|debtors|supplier|suppliers|purchase|purchases|kharid|payment|payments|collect|collection|collections|received|paid|profit|margin|loss|munafa|expense|expenses|kharch|report|reports|summary|gst|tax|aaj|kal|parso|today|yesterday|month|months|week|weeks|year|years|daily|weekly|monthly|yearly|annual|quarter|fy|mahina|mahine|hafta|hafte|saptah|saal|tarikh|tareekh|compare|comparison|versus|vs|tulna|total|revenue|earn|kamai|jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december|20\d{2})\b|बिक्री|बिल|स्टॉक|उधार|ग्राहक|सप्लायर|मुनाफा|खर्च|सामान|कीमत|बाकी|खाता|पेमेंट|आज|कल|परसों|महीना|महीने|हफ्ता|हफ्ते|सप्ताह|साल|तारीख|तुलना|बनाम|रिपोर्ट|लेनदेन|ऑर्डर|वार्षिक|मासिक|साप्ताहिक/i;

function isSimpleAssistantQuery(message: string, requestedMode: unknown, hasShopContext: boolean): boolean {
  if (requestedMode === 'simple') return true;
  if (requestedMode === 'shop' && hasShopContext) return false;
  if (SHOP_QUERY_REGEX.test(message)) return false;
  return true;
}

function buildLanguageRule(language: AssistantLanguage): string {
  return language === 'hi'
    ? 'Always reply in natural, polite Hindi (Devanagari script). Keep numbers crisp and easy to speak aloud.'
    : language === 'hinglish'
      ? 'Always reply in natural, polite Hinglish (Roman script, friendly Indian shopkeeper tone, e.g., "Aaj aapki total sale ₹2,450 hui hai.").'
      : 'Always reply in clear, concise, polite Indian English.';
}

function buildSimpleSystemInstruction(
  language: AssistantLanguage,
  ownerName: string,
  shopName: string
): string {
  const identityBits: string[] = [];
  if (ownerName) identityBits.push(`Shop owner's name: ${ownerName}.`);
  if (shopName) identityBits.push(`Shop name: ${shopName}.`);
  return [
    'You are the friendly voice assistant for "Dukaan Manager", an Indian retail shop management app.',
    buildLanguageRule(language),
    'Reply in 1 short, plain spoken sentence without markdown, bullets, or asterisks.',
    'If the user asks about shop records (sales, stock, bills, udhaar, profit), tell them to ask specifically about that shop record so live data can be checked.',
    ...identityBits,
  ].join(' ');
}

function buildSystemInstruction(
  language: AssistantLanguage,
  shopContext: unknown,
  dateAnalytics?: unknown
): string {
  const sections = [
    'You are the voice assistant for "Dukaan Manager", a real Indian retail shop management app.',
    buildLanguageRule(language),
    'Keep every reply concise and natural (1 to 4 short sentences, plain spoken style without markdown symbols, bullet lists, or asterisks) so it reads aloud cleanly.',
    'STRICT GROUNDING RULE: Answer ONLY from the LIVE DATA JSON below (all dates use Asia/Kolkata IST timezone). Never guess, invent, extrapolate, or estimate sales, profits, expenses, orders, stock quantities, customer balances, or prices that are not present in the JSON.',
    'DATE ANALYTICS HONESTY RULE: If dateAnalytics is provided and a period has hasData === false, honestly state that no sales, bill, payment, or expense records were found for that exact date or period. If profitDataComplete === false, say profit cannot be calculated accurately because item-level cost snapshots are missing. If missingCostItemCount > 0, briefly mention some items had zero purchase price snapshot. If truncated === true, mention the range hit the read limit and totals may be partial. For comparisons, state exact values for both periods and the diff/percentChange (skip percentage if baseline is 0 / percentChange is null). Mention dates clearly.',
    'ACTION RULE: You NEVER modify the database directly. Only if the user clearly asks to create/prepare/make a bill or invoice for a product (and optionally quantity/customer), set action.type to "prepare_bill" and fill productName, quantity (default 1), customerName (if mentioned), and a short summary so the shopkeeper can confirm before opening Billing. Otherwise set action.type to "none".',
  ];

  if (dateAnalytics && typeof dateAnalytics === 'object') {
    sections.push(`DATE-BASED SALES ANALYTICS (IST Asia/Kolkata, from Firestore):\n${JSON.stringify(dateAnalytics)}`);
  }
  if (shopContext && typeof shopContext === 'object' && Object.keys(shopContext).length > 0) {
    sections.push(`LIVE SHOP SNAPSHOT (from Firestore):\n${JSON.stringify(shopContext)}`);
  } else if (!dateAnalytics) {
    sections.push('LIVE SHOP DATA (from Firestore):\n{}');
  }
  return sections.join('\n\n');
}

function getSpeechLanguageCode(language: AssistantLanguage): string {
  if (language === 'hi') return 'hi-IN';
  if (language === 'hinglish') return 'hi-IN';
  return 'en-IN';
}

const ALLOWED_CORS_ORIGINS = new Set<string>([
  'https://localhost',
  'capacitor://localhost',
]);

function registerAllowedOrigin(raw: string | undefined) {
  if (!raw) return;
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost') {
        ALLOWED_CORS_ORIGINS.add(parsed.origin);
      }
    } catch {
      // Ignore invalid origin entries
    }
  }
}

registerAllowedOrigin(process.env.APP_URL);
registerAllowedOrigin(process.env.ALLOWED_ORIGINS);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_CORS_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    if (origin && !ALLOWED_CORS_ORIGINS.has(origin)) {
      res.status(403).json({ error: 'Origin not allowed.' });
      return;
    }
    res.status(204).end();
    return;
  }
  next();
});
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
});

// Protect AI routes with IP guard, Firebase ID-token auth, and per-user/IP rate limits
app.use('/api/assistant', assistantIpGuard, requireFirebaseAuth);

// AI Assistant chat grounded in live Firestore shop context
app.post('/api/assistant/chat', chatUserRateLimit, chatIpRateLimit, async (req: AuthenticatedRequest, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Please check the Settings > Secrets panel.',
      });
      return;
    }

    const body = req.body as {
      message?: unknown;
      language?: unknown;
      mode?: unknown;
      ownerName?: unknown;
      shopName?: unknown;
      history?: unknown;
      shopContext?: unknown;
      dateAnalytics?: unknown;
    };

    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1200) : '';
    if (!message) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }

    const language: AssistantLanguage =
      body.language === 'hi' || body.language === 'en' || body.language === 'hinglish'
        ? body.language
        : 'hinglish';

    const hasDateAnalytics = Boolean(
      body.dateAnalytics && typeof body.dateAnalytics === 'object' && Object.keys(body.dateAnalytics).length > 0
    );
    const hasShopContext =
      hasDateAnalytics ||
      Boolean(body.shopContext && typeof body.shopContext === 'object' && Object.keys(body.shopContext).length > 0);
    const simpleMode = isSimpleAssistantQuery(message, body.mode, hasShopContext);
    const ownerName = typeof body.ownerName === 'string' ? body.ownerName.trim().slice(0, 120) : '';
    const shopName = typeof body.shopName === 'string' ? body.shopName.trim().slice(0, 120) : '';

    const historyCap = simpleMode ? 4 : 6;
    const rawHistory = Array.isArray(body.history) ? body.history.slice(-historyCap) : [];
    const safeHistory: ChatMessageInput[] = rawHistory
      .filter(
        (m): m is ChatMessageInput =>
          Boolean(m) &&
          typeof m === 'object' &&
          ((m as ChatMessageInput).role === 'user' || (m as ChatMessageInput).role === 'assistant') &&
          typeof (m as ChatMessageInput).text === 'string' &&
          (m as ChatMessageInput).text.trim().length > 0
      )
      .map((m) => ({ role: m.role, text: m.text.trim().slice(0, 400) }));

    const historyText = safeHistory.length
      ? `Recent conversation:\n${safeHistory
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
          .join('\n')}\n\n`
      : '';

    const reqStartMs = Date.now();

    if (simpleMode) {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: FAST_CHAT_MODEL,
          input: `${historyText}User: ${message}`,
          system_instruction: buildSimpleSystemInstruction(language, ownerName, shopName),
          generation_config: { thinking_level: 'minimal' },
          store: false,
        }),
        UPSTREAM_CHAT_TIMEOUT_MS,
        'AI response timed out. Please try again.'
      );

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({ error: 'Assistant returned an empty response. Please try again.' });
        return;
      }

      res.json({
        reply: reply.slice(0, 800),
        action: { type: 'none' },
        meta: { mode: 'simple', model: FAST_CHAT_MODEL, durationMs: Date.now() - reqStartMs },
      });
      return;
    }

    const interaction = await withTimeout(
      ai.interactions.create({
        model: FAST_CHAT_MODEL,
        input: `${historyText}Shopkeeper question: ${message}`,
        system_instruction: buildSystemInstruction(language, body.shopContext, body.dateAnalytics),
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: CHAT_RESPONSE_SCHEMA,
        },
        store: false,
      }),
      UPSTREAM_CHAT_TIMEOUT_MS,
      'AI response timed out. Please try again.'
    );

    const rawText = interaction.output_text?.trim() || '';
    if (!rawText) {
      res.status(502).json({ error: 'Assistant returned an empty response. Please try again.' });
      return;
    }

    let parsed: AssistantChatResponse;
    try {
      const json = JSON.parse(rawText) as Partial<AssistantChatResponse>;
      const reply = typeof json.reply === 'string' && json.reply.trim()
        ? json.reply.trim()
        : 'Sorry, I could not understand that response.';
      const actionType = json.action?.type === 'prepare_bill' ? 'prepare_bill' : 'none';
      const qty = Number(json.action?.quantity);
      parsed = {
        reply,
        action:
          actionType === 'prepare_bill'
            ? {
                type: 'prepare_bill',
                productName: typeof json.action?.productName === 'string' ? json.action.productName.trim().slice(0, 120) : '',
                quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
                customerName: typeof json.action?.customerName === 'string' ? json.action.customerName.trim().slice(0, 120) : '',
                summary: typeof json.action?.summary === 'string' ? json.action.summary.trim().slice(0, 240) : '',
              }
            : { type: 'none' },
      };
    } catch {
      parsed = {
        reply: rawText.slice(0, 800),
        action: { type: 'none' },
      };
    }

    res.json({
      ...parsed,
      meta: { mode: 'shop', model: FAST_CHAT_MODEL, durationMs: Date.now() - reqStartMs },
    });
  } catch (err) {
    const errCode = (err as { code?: string } | null)?.code;
    if (errCode === 'AI_TIMEOUT') {
      res.status(504).json({
        code: 'AI_TIMEOUT',
        error: 'AI response timed out. Please try again.',
      });
      return;
    }
    const upstreamAuth = isUpstreamAuthError(err);
    const status = upstreamAuth ? 502 : getApiErrorStatus(err);
    console.error('Assistant chat error:', status, err instanceof Error ? err.message : 'Unknown error');
    res.status(status).json({
      ...(upstreamAuth ? { code: 'AI_SERVICE_AUTH_FAILED' } : {}),
      error: getApiErrorMessage(err, 'Unable to reach AI Assistant right now.'),
    });
  }
});

// Parse complex natural-language date queries (English/Hinglish/Hindi) in Asia/Kolkata
app.post('/api/assistant/parse-date', dateParseUserRateLimit, async (req: AuthenticatedRequest, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured.' });
      return;
    }
    const body = req.body as { message?: unknown; todayIst?: unknown };
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 500) : '';
    const todayIst = isValidIsoDateStr(body.todayIst) ? body.todayIst : '';
    if (!message || !todayIst) {
      res.status(400).json({ error: 'message and valid todayIst (YYYY-MM-DD) are required.' });
      return;
    }

    const interaction = await withTimeout(
      ai.interactions.create({
        model: FAST_CHAT_MODEL,
        input: `Today (IST / Asia/Kolkata): ${todayIst}\nUser query: ${message}`,
        system_instruction: [
          'Extract date periods for Indian retail sales analytics from the user query (English, Hinglish, or Hindi).',
          'All dates must be valid YYYY-MM-DD in Asia/Kolkata (IST). Weeks start Monday and end Sunday. Indian FY runs Apr 1 to Mar 31.',
          'If the user compares two dates or two ranges, set reportType="comparison" and return exactly 2 periods.',
          'If the query asks for a single date, week, month, year, or range, return exactly 1 period.',
          'If no date or time period is referenced, set isDateQuery=false, reportType="none", and periods=[].',
          'Set needsInventoryContext=true only if the user also asks about current stock, low stock, pending udhaar ledger, debtors, or creating a bill.',
          'Do not guess unrelated future dates for historical sales queries.',
        ].join(' '),
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: DATE_PARSE_SCHEMA,
        },
        store: false,
      }),
      UPSTREAM_DATE_PARSE_TIMEOUT_MS,
      'Date parsing timed out.'
    );

    const rawText = interaction.output_text?.trim() || '';
    if (!rawText) {
      res.json({ isDateQuery: false, reportType: 'none', needsInventoryContext: false, periods: [] });
      return;
    }

    const parsed = JSON.parse(rawText) as {
      isDateQuery?: unknown;
      reportType?: unknown;
      needsInventoryContext?: unknown;
      periods?: unknown;
    };

    const allowedReportTypes = new Set([
      'single',
      'daily',
      'weekly',
      'monthly',
      'yearly',
      'range',
      'comparison',
      'none',
    ]);
    const rawReportType = typeof parsed.reportType === 'string' && allowedReportTypes.has(parsed.reportType)
      ? parsed.reportType
      : 'none';

    const rawPeriods = Array.isArray(parsed.periods) ? parsed.periods.slice(0, 2) : [];
    const validPeriods = rawPeriods
      .filter((p): p is { label?: unknown; startDate?: unknown; endDate?: unknown } => Boolean(p && typeof p === 'object'))
      .map((p) => {
        const s = isValidIsoDateStr(p.startDate) ? p.startDate.trim() : '';
        const e = isValidIsoDateStr(p.endDate) ? p.endDate.trim() : '';
        if (!s || !e) return null;
        const startDate = s <= e ? s : e;
        const endDate = s <= e ? e : s;
        const label =
          typeof p.label === 'string' && p.label.trim()
            ? p.label.trim().slice(0, 80)
            : startDate === endDate
              ? startDate
              : `${startDate} to ${endDate}`;
        return { label, startDate, endDate };
      })
      .filter((p): p is { label: string; startDate: string; endDate: string } => p !== null);

    if (!parsed.isDateQuery || validPeriods.length === 0 || rawReportType === 'none') {
      res.json({ isDateQuery: false, reportType: 'none', needsInventoryContext: Boolean(parsed.needsInventoryContext), periods: [] });
      return;
    }

    const finalType =
      validPeriods.length === 2
        ? 'comparison'
        : rawReportType === 'comparison'
          ? 'range'
          : rawReportType;

    res.json({
      isDateQuery: true,
      reportType: finalType,
      needsInventoryContext: Boolean(parsed.needsInventoryContext),
      periods: validPeriods,
    });
  } catch (err) {
    const errCode = (err as { code?: string } | null)?.code;
    if (errCode === 'AI_TIMEOUT') {
      res.status(504).json({ code: 'AI_TIMEOUT', error: 'Date parsing timed out.' });
      return;
    }
    const upstreamAuth = isUpstreamAuthError(err);
    const status = upstreamAuth ? 502 : getApiErrorStatus(err);
    console.error('Assistant parse-date error:', status, err instanceof Error ? err.message : 'Unknown error');
    res.status(status).json({
      ...(upstreamAuth ? { code: 'AI_SERVICE_AUTH_FAILED' } : {}),
      error: getApiErrorMessage(err, 'Unable to parse date range right now.'),
    });
  }
});

// Server-side female voice TTS using Gemini 3.8 Flash TTS (returns complete WAV).
// Switched from gemini-3.8-flash-lite-tts after live probes timed out (>25s), whereas
// gemini-3.8-flash-tts responded in ~3.9-4.9s for English and Hindi/Hinglish.
const TTS_MODEL = 'gemini-3.8-flash-tts';

app.post('/api/assistant/tts', ttsUserRateLimit, ttsIpRateLimit, async (req: AuthenticatedRequest, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        code: 'AI_TTS_UNAVAILABLE',
        error: 'GEMINI_API_KEY is not configured.',
      });
      return;
    }

    const body = req.body as { text?: unknown; language?: unknown };
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 700) : '';
    if (!text) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }

    const language: AssistantLanguage =
      body.language === 'hi' || body.language === 'en' || body.language === 'hinglish'
        ? body.language
        : 'hinglish';

    const interaction = await withTimeout(
      audioAi.interactions.create({
        model: TTS_MODEL,
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Warm, friendly, clear Indian female shop assistant voice',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: getSpeechLanguageCode(language),
              voice: 'Kore',
            },
          ],
        },
        store: false,
      }),
      UPSTREAM_TTS_TIMEOUT_MS,
      'Voice synthesis timed out.'
    );

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({
        code: 'AI_TTS_UNAVAILABLE',
        error: 'No audio returned by TTS model.',
      });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      model: TTS_MODEL,
    });
  } catch (err) {
    const errCode = (err as { code?: string } | null)?.code;
    if (errCode === 'AI_TIMEOUT') {
      res.status(504).json({
        code: 'AI_TIMEOUT',
        error: 'Voice synthesis timed out.',
      });
      return;
    }
    const upstreamAuth = isUpstreamAuthError(err);
    const status = upstreamAuth ? 502 : getApiErrorStatus(err);
    console.error('Assistant TTS error:', status, err instanceof Error ? err.message : 'Unknown error');
    res.status(status).json({
      code: upstreamAuth ? 'AI_SERVICE_AUTH_FAILED' : 'AI_TTS_UNAVAILABLE',
      error: getApiErrorMessage(err, 'Voice synthesis unavailable right now.'),
    });
  }
});

// Unknown /api routes return JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const assetsDir = path.join(distDir, 'assets') + path.sep;
    const unhashedAssetsDir = path.join(distDir, 'assets', 'aistudio') + path.sep;
    const noCacheNames = new Set([
      'index.html',
      'sw.js',
      'manifest.webmanifest',
      'registerSW.js',
      'offline.html',
    ]);
    const fingerprintedAssetRegex = /-[A-Za-z0-9_-]{8}\.(?:js|mjs|css|woff|woff2|png|jpg|jpeg|webp|svg)$/i;
    const staticExtRegex = /\.(?:js|mjs|css|png|jpg|jpeg|webp|gif|svg|ico|woff|woff2|ttf|json|webmanifest|map|txt|xml)$/i;

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          if (noCacheNames.has(baseName)) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (
            filePath.startsWith(assetsDir) &&
            !filePath.startsWith(unhashedAssetsDir) &&
            fingerprintedAssetRegex.test(baseName)
          ) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
          }
        },
      })
    );

    app.use((req, res) => {
      if (req.path.startsWith('/assets/') || staticExtRegex.test(req.path)) {
        res.status(404).end();
        return;
      }
      if (fs.existsSync(distIndexFile)) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.sendFile(distIndexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dukaan Manager server running on http://localhost:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
