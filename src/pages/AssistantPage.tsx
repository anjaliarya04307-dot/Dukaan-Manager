import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
  Square,
  RefreshCw,
  ReceiptIndianRupee,
  AlertCircle,
  Loader2,
  Check,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { BrandLogo } from '../components/common/BrandLogo';
import { resolveApiUrl } from '../lib/api';
import { isNativeAndroid } from '../lib/native';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { auth } from '../lib/firebase';
import { fetchAllShopCollections, fetchAnalyticsRangeData, type AnalyticsRangeResult } from '../services/shopDataService';
import { Bill, BillItem, Customer, Expense, Payment, Product, Purchase, Supplier } from '../types/models';
import { formatINR, roundMoney } from '../utils/format';
import {
  buildComparisonAnalytics,
  buildPeriodSpec,
  computePeriodAnalytics,
  getIstDateParts,
  getIstDayBounds,
  getIstMonthRange,
  hasDateCue,
  isValidDateKey,
  parseDateAnalyticsQuery,
  todayIstDateKey,
  type DateAnalyticsPayload,
  type ParsedDateQuery,
} from '../utils/salesAnalytics';

type VoiceState = 'ready' | 'listening' | 'processing' | 'speaking' | 'error';

interface AssistantAction {
  type: 'none' | 'prepare_bill';
  productName?: string;
  quantity?: number;
  customerName?: string;
  summary?: string;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestampMs: number;
  action?: AssistantAction;
  actionHandled?: boolean;
}

interface BillDraftRequest {
  productName?: string;
  quantity?: number;
  customerName?: string;
}

interface AssistantPageProps {
  onPrepareBill: (draft: BillDraftRequest) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const SUGGESTIONS: Record<'hinglish' | 'hi' | 'en', string[]> = {
  hinglish: [
    'Aaj kitni sale hui?',
    'Aaj aur kal ki sale compare karo',
    'Pichle mahine kitna profit hua?',
    'Low stock products kaun se hain?',
  ],
  hi: [
    'आज कितनी बिक्री हुई?',
    'आज और कल की बिक्री की तुलना करो',
    'पिछले महीने कितना मुनाफा हुआ?',
    'कम स्टॉक वाले प्रोडक्ट कौन से हैं?',
  ],
  en: [
    'What are my total sales today?',
    'Compare today vs yesterday sales',
    'Last month revenue and profit report',
    'Which products are low on stock?',
  ],
};

interface ShopDataset {
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  bills: Bill[];
  billItems: BillItem[];
  payments: Payment[];
  purchases: Purchase[];
  expenses: Expense[];
}

const SHOP_QUERY_REGEX =
  /\b(sale|sales|bikri|bech|bill|bills|invoice|banao|prepare|order|orders|transaction|transactions|stock|inventory|product|products|item|items|price|rate|cost|mrp|qty|quantity|low|khatam|udhaar|udhar|due|dues|pending|balance|baaki|baki|khata|customer|customers|grahak|debtor|debtors|supplier|suppliers|purchase|purchases|kharid|payment|payments|collect|collection|collections|received|paid|profit|margin|loss|munafa|expense|expenses|kharch|report|reports|summary|gst|tax|aaj|kal|parso|today|yesterday|month|months|week|weeks|year|years|daily|weekly|monthly|yearly|annual|quarter|fy|mahina|mahine|hafta|hafte|saptah|saal|tarikh|tareekh|compare|comparison|versus|vs|tulna|total|revenue|earn|kamai|jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december|20\d{2})\b|बिक्री|बिल|स्टॉक|उधार|ग्राहक|सप्लायर|मुनाफा|खर्च|सामान|कीमत|बाकी|खाता|पेमेंट|आज|कल|परसों|महीना|महीने|हफ्ता|हफ्ते|सप्ताह|साल|तारीख|तुलना|बनाम|रिपोर्ट|लेनदेन|ऑर्डर|वार्षिक|मासिक|साप्ताहिक/i;

const CHAT_TIMEOUT_MS = 18_000;
const DATE_PARSE_TIMEOUT_MS = 8_000;
const TTS_TIMEOUT_MS = 9_000;
const TTS_FAILURE_COOLDOWN_MS = 60_000;
const MAX_RANGE_CACHE_ENTRIES = 20;
const RANGE_CACHE_TTL_MS = 60_000;

export const AssistantPage: React.FC<AssistantPageProps> = ({ onPrepareBill }) => {
  const { shop, firebaseUser, userProfile, appSettings, dataVersion } = useAuth();
  const { planTier } = useTheme();
  const { showToast } = useToast();

  const [dataset, setDataset] = useState<ShopDataset | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [language, setLanguage] = useState<'hinglish' | 'hi' | 'en'>(
    appSettings?.language || 'hinglish'
  );
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [voiceState, setVoiceState] = useState<VoiceState>('ready');
  const [statusMessage, setStatusMessage] = useState('Tap the mic and speak, or type below.');
  const [inputText, setInputText] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [speechSupported, setSpeechSupported] = useState(true);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inFlightRef = useRef(false);
  const shopDataPromiseRef = useRef<Promise<ShopDataset | null> | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const dateParseAbortRef = useRef<AbortController | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const ttsCooldownUntilRef = useRef<number>(0);
  const rangeCacheRef = useRef<Map<string, { data: AnalyticsRangeResult; cachedAt: number }>>(new Map());

  useEffect(() => {
    setSpeechSupported(isNativeAndroid() || Boolean(getSpeechRecognitionCtor()));
  }, []);

  useEffect(() => {
    if (appSettings?.language) {
      setLanguage(appSettings.language);
    }
  }, [appSettings?.language]);

  const loadShopData = useCallback(async (): Promise<ShopDataset | null> => {
    if (!shop || !firebaseUser) return null;
    if (shopDataPromiseRef.current) {
      return shopDataPromiseRef.current;
    }

    setLoadingData(true);
    const promise = (async () => {
      try {
        const all = await fetchAllShopCollections(shop.id, firebaseUser.uid);
        const nextDataset: ShopDataset = {
          products: all.products,
          customers: all.customers,
          suppliers: all.suppliers,
          bills: all.bills,
          billItems: all.billItems,
          payments: all.payments,
          purchases: all.purchases,
          expenses: all.expenses,
        };
        setDataset(nextDataset);
        return nextDataset;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load shop data.', 'error');
        return null;
      } finally {
        shopDataPromiseRef.current = null;
        setLoadingData(false);
      }
    })();

    shopDataPromiseRef.current = promise;
    return promise;
  }, [shop, firebaseUser, showToast]);

  useEffect(() => {
    rangeCacheRef.current.clear();
    loadShopData();
  }, [loadShopData, dataVersion]);

  useEffect(() => {
    if (messages.length > 0) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, voiceState]);

  const stopAllAudio = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore already-stopped recognition
      }
      recognitionRef.current = null;
    }
    if (isNativeAndroid()) {
      void SpeechRecognition.stop().catch(() => {});
    }
    setInterimTranscript('');
  }, []);

  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
      dateParseAbortRef.current?.abort();
      stopListening();
      stopAllAudio();
    };
  }, [stopAllAudio, stopListening]);

  // Build grounded live context from Firestore records (IST Asia/Kolkata bounds)
  const buildShopContext = useCallback(
    (data: ShopDataset) => {
      const todayKey = todayIstDateKey();
      const todayParts = getIstDateParts();
      const monthRange = getIstMonthRange(todayParts.year, todayParts.month);
      const todayBounds = getIstDayBounds(todayKey, todayKey);
      const monthBounds = getIstDayBounds(monthRange.startDate, todayKey);

      const todayBills = data.bills.filter(
        (b) => b.createdAtMs >= todayBounds.startMs && b.createdAtMs <= todayBounds.endMs
      );
      const todayBillSales = roundMoney(todayBills.reduce((s, b) => s + b.grandTotal, 0));
      const todayBillPending = roundMoney(todayBills.reduce((s, b) => s + b.remainingBalance, 0));
      const todayCollections = roundMoney(
        data.payments
          .filter(
            (p) =>
              p.direction === 'received' &&
              p.createdAtMs >= todayBounds.startMs &&
              p.createdAtMs <= todayBounds.endMs
          )
          .reduce((s, p) => s + p.amount, 0)
      );

      const monthBills = data.bills.filter(
        (b) => b.createdAtMs >= monthBounds.startMs && b.createdAtMs <= monthBounds.endMs
      );
      const monthBillIds = new Set(monthBills.map((b) => b.id));
      const monthRevenue = roundMoney(monthBills.reduce((s, b) => s + b.grandTotal, 0));
      const monthTax = roundMoney(monthBills.reduce((s, b) => s + (b.taxAmount || 0), 0));
      const monthCogs = roundMoney(
        data.billItems
          .filter((item) => monthBillIds.has(item.billId))
          .reduce((s, item) => s + item.purchasePriceSnapshot * item.quantity, 0)
      );
      const monthExpenses = roundMoney(
        data.expenses
          .filter((e) => e.createdAtMs >= monthBounds.startMs && e.createdAtMs <= monthBounds.endMs)
          .reduce((s, e) => s + e.amount, 0)
      );
      const monthGrossProfit = roundMoney(monthRevenue - monthTax - monthCogs);
      const monthNetProfit = roundMoney(monthGrossProfit - monthExpenses);

      const activeProducts = data.products.filter((p) => !p.isArchived);
      const lowStockProducts = activeProducts
        .filter((p) => p.stockQty <= p.minStockAlert)
        .slice(0, 25)
        .map((p) => ({
          name: p.name,
          stockQty: p.stockQty,
          minStockAlert: p.minStockAlert,
          unit: p.unit,
          sellingPrice: p.sellingPrice,
        }));

      const totalPendingUdhaar = roundMoney(
        data.bills.reduce((s, b) => s + Math.max(0, b.remainingBalance), 0)
      );

      const pendingByCustomer = new Map<string, { name: string; phone: string; amount: number; bills: number }>();
      for (const bill of data.bills) {
        if (bill.remainingBalance <= 0) continue;
        const prev = pendingByCustomer.get(bill.customerId) || {
          name: bill.customerName,
          phone: bill.customerPhone || '',
          amount: 0,
          bills: 0,
        };
        prev.amount = roundMoney(prev.amount + bill.remainingBalance);
        prev.bills += 1;
        pendingByCustomer.set(bill.customerId, prev);
      }

      const topDebtors = Array.from(pendingByCustomer.values())
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 15);

      const totalSupplierPayable = roundMoney(
        data.suppliers.reduce((s, sup) => s + Math.max(0, sup.remainingBalance), 0)
      );

      return {
        shopName: shop?.shopName || 'Dukaan Manager',
        currency: shop?.currencySymbol || '₹',
        today: {
          sales: todayBillSales,
          billsGenerated: todayBills.length,
          collectionsReceived: todayCollections,
          unpaidFromTodayBills: todayBillPending,
        },
        thisMonth: {
          sales: monthRevenue,
          billsGenerated: monthBills.length,
          taxCollected: monthTax,
          costOfGoodsSold: monthCogs,
          expenses: monthExpenses,
          grossProfit: monthGrossProfit,
          netProfit: monthNetProfit,
        },
        totals: {
          activeProducts: activeProducts.length,
          lowStockCount: lowStockProducts.length,
          totalCustomers: data.customers.filter((c) => !c.isArchived).length,
          totalSuppliers: data.suppliers.filter((s) => !s.isArchived).length,
          totalPendingUdhaar,
          totalSupplierPayable,
          totalBillsAllTime: data.bills.length,
        },
        lowStockProducts,
        topUdhaarCustomers: topDebtors,
        productCatalogSample: activeProducts.slice(0, 40).map((p) => ({
          name: p.name,
          stockQty: p.stockQty,
          unit: p.unit,
          sellingPrice: p.sellingPrice,
          purchasePrice: p.purchasePrice,
        })),
        recentBills: data.bills.slice(0, 10).map((b) => ({
          billNumber: b.billNumber,
          customerName: b.customerName,
          grandTotal: b.grandTotal,
          amountPaid: b.amountPaid,
          remainingBalance: b.remainingBalance,
          status: b.paymentStatus,
        })),
      };
    },
    [shop]
  );

  const speakWithBrowserFallback = useCallback(
    (text: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setVoiceState('ready');
        setStatusMessage('Ready');
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = language === 'en' ? 'en-IN' : 'hi-IN';
        utter.rate = Math.min(1.8, Math.max(0.6, appSettings?.voiceRate || 1));

        const voices = window.speechSynthesis.getVoices();
        let selected = appSettings?.voiceName
          ? voices.find((v) => v.name === appSettings.voiceName)
          : undefined;

        if (!selected) {
          const femaleHints = /female|woman|heera|kalpana|swara|lekha|aditi|raveena|priya|veena|samantha|zira|google.*hindi|india/i;
          selected =
            voices.find((v) => v.lang.toLowerCase().startsWith(language === 'en' ? 'en-in' : 'hi') && femaleHints.test(v.name)) ||
            voices.find((v) => v.lang.toLowerCase().startsWith(language === 'en' ? 'en' : 'hi')) ||
            voices.find((v) => femaleHints.test(v.name));
        }
        if (selected) utter.voice = selected;

        utter.onstart = () => {
          setVoiceState('speaking');
          setStatusMessage('Speaking reply...');
        };
        utter.onend = () => {
          setVoiceState('ready');
          setStatusMessage('Ready. Tap mic to ask another question.');
        };
        utter.onerror = () => {
          setVoiceState('ready');
          setStatusMessage('Ready');
        };
        window.speechSynthesis.speak(utter);
      } catch {
        setVoiceState('ready');
        setStatusMessage('Ready');
      }
    },
    [appSettings?.voiceName, appSettings?.voiceRate, language]
  );

  const fetchAssistantWithAuth = useCallback(
    async (
      url: string,
      body: Record<string, unknown>,
      timeoutMs: number,
      abortRef: React.MutableRefObject<AbortController | null>
    ): Promise<Response> => {
      const activeUser = firebaseUser ?? auth.currentUser;
      if (!activeUser) {
        throw new Error('Please sign in to continue using the AI Assistant.');
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const timer = window.setTimeout(() => controller.abort(), timeoutMs);

      try {
        const sendOnce = async (forceRefresh: boolean): Promise<Response> => {
          const idToken = await activeUser.getIdToken(forceRefresh);
          return fetch(resolveApiUrl(url), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
        };

        const firstRes = await sendOnce(false);
        if (firstRes.status !== 401) {
          return firstRes;
        }

        const errPayload = (await firstRes.clone().json().catch(() => ({}))) as { code?: string };
        const isFirebaseAuthError =
          errPayload.code === 'AUTH_MISSING' || errPayload.code === 'AUTH_INVALID';
        if (!isFirebaseAuthError) {
          return firstRes;
        }

        // Retry exactly once with a freshly refreshed Firebase ID token.
        return sendOnce(true);
      } finally {
        window.clearTimeout(timer);
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [firebaseUser]
  );

  const speakReply = useCallback(
    async (text: string) => {
      if (!autoSpeak || !text.trim()) {
        setVoiceState('ready');
        setStatusMessage('Ready');
        return;
      }
      stopAllAudio();

      // If server TTS recently failed/timed out, jump straight to browser voice
      if (Date.now() < ttsCooldownUntilRef.current) {
        speakWithBrowserFallback(text);
        return;
      }

      setVoiceState('speaking');
      setStatusMessage('Speaking reply...');

      try {
        const res = await fetchAssistantWithAuth(
          '/api/assistant/tts',
          { text, language },
          TTS_TIMEOUT_MS,
          ttsAbortRef
        );
        if (!res.ok) {
          if (res.status >= 500 || res.status === 429) {
            ttsCooldownUntilRef.current = Date.now() + TTS_FAILURE_COOLDOWN_MS;
          }
          throw new Error('TTS unavailable');
        }
        const payload = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (!payload.audioBase64) {
          throw new Error('Missing audio payload');
        }

        const audio = new Audio(`data:${payload.mimeType || 'audio/wav'};base64,${payload.audioBase64}`);
        audio.playbackRate = Math.min(1.5, Math.max(0.75, appSettings?.voiceRate || 1));
        audioRef.current = audio;
        audio.onended = () => {
          audioRef.current = null;
          setVoiceState('ready');
          setStatusMessage('Ready. Tap mic to ask another question.');
        };
        audio.onerror = () => {
          audioRef.current = null;
          speakWithBrowserFallback(text);
        };
        await audio.play();
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        if (isAbort) {
          ttsCooldownUntilRef.current = Date.now() + TTS_FAILURE_COOLDOWN_MS;
        }
        speakWithBrowserFallback(text);
      }
    },
    [appSettings?.voiceRate, autoSpeak, fetchAssistantWithAuth, language, speakWithBrowserFallback, stopAllAudio]
  );

  const fetchRangeCached = useCallback(
    async (startMs: number, endMs: number): Promise<AnalyticsRangeResult> => {
      if (!shop || !firebaseUser) {
        throw new Error('Please sign in to query sales records.');
      }
      const key = `${shop.id}:${startMs}:${endMs}`;
      const hit = rangeCacheRef.current.get(key);
      if (hit && Date.now() - hit.cachedAt < RANGE_CACHE_TTL_MS) {
        return hit.data;
      }
      const result = await fetchAnalyticsRangeData(shop.id, firebaseUser.uid, startMs, endMs);
      if (rangeCacheRef.current.size >= MAX_RANGE_CACHE_ENTRIES) {
        const oldestKey = rangeCacheRef.current.keys().next().value;
        if (oldestKey) rangeCacheRef.current.delete(oldestKey);
      }
      rangeCacheRef.current.set(key, { data: result, cachedAt: Date.now() });
      return result;
    },
    [shop, firebaseUser]
  );

  const resolveDateQueryWithAi = useCallback(
    async (message: string): Promise<ParsedDateQuery | null> => {
      const res = await fetchAssistantWithAuth(
        '/api/assistant/parse-date',
        { message, todayIst: todayIstDateKey() },
        DATE_PARSE_TIMEOUT_MS,
        dateParseAbortRef
      );
      if (!res.ok) return null;
      const data = (await res.json().catch(() => ({}))) as {
        isDateQuery?: boolean;
        reportType?: ParsedDateQuery['reportType'] | 'none';
        needsInventoryContext?: boolean;
        periods?: Array<{ label?: string; startDate?: string; endDate?: string }>;
      };
      if (!data.isDateQuery || !Array.isArray(data.periods) || data.periods.length === 0 || data.reportType === 'none') {
        return null;
      }
      const validPeriods = data.periods
        .slice(0, 2)
        .filter((p) => p.startDate && p.endDate && isValidDateKey(p.startDate) && isValidDateKey(p.endDate))
        .map((p) => buildPeriodSpec(p.startDate!, p.endDate!, p.label));
      if (validPeriods.length === 0) return null;
      const reportType: ParsedDateQuery['reportType'] =
        validPeriods.length === 2
          ? 'comparison'
          : data.reportType || 'range';
      return {
        reportType,
        periods: validPeriods,
        needsInventoryContext: Boolean(data.needsInventoryContext),
        source: 'ai',
      };
    },
    [fetchAssistantWithAuth]
  );

  const sendQuestion = useCallback(
    async (question: string) => {
      const clean = question.trim();
      const activeUser = firebaseUser ?? auth.currentUser;
      if (!clean || !shop || inFlightRef.current) return;
      if (!activeUser) {
        const msg = 'Please sign in to continue using the AI Assistant.';
        setVoiceState('error');
        setStatusMessage(msg);
        showToast(msg, 'error');
        return;
      }

      inFlightRef.current = true;
      stopListening();
      stopAllAudio();
      setInputText('');
      setVoiceState('processing');

      const localDateQuery = parseDateAnalyticsQuery(clean);
      const maybeDateShopQuery = SHOP_QUERY_REGEX.test(clean);
      const requiresShopData = Boolean(localDateQuery) || maybeDateShopQuery;
      setStatusMessage(
        localDateQuery
          ? 'Analyzing sales records for your date...'
          : requiresShopData
            ? 'Checking your shop records...'
            : 'Thinking...'
      );

      const userTurn: ChatTurn = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: clean,
        timestampMs: Date.now(),
      };
      setMessages((prev) => [...prev, userTurn]);

      try {
        const requestBody: Record<string, unknown> = {
          message: clean,
          language,
          mode: requiresShopData ? 'shop' : 'simple',
          ownerName: userProfile?.ownerName || shop.ownerName || activeUser.displayName || '',
          shopName: shop.shopName || '',
          history: messages
            .slice(requiresShopData ? -6 : -4)
            .map((m) => ({ role: m.role, text: m.text.slice(0, 400) })),
        };

        if (requiresShopData) {
          let resolvedDateQuery: ParsedDateQuery | null = localDateQuery;
          if (!resolvedDateQuery && hasDateCue(clean)) {
            resolvedDateQuery = await resolveDateQueryWithAi(clean).catch(() => null);
          }

          if (resolvedDateQuery && resolvedDateQuery.periods.length > 0) {
            setStatusMessage('Querying date-range records...');
            let dateAnalytics: DateAnalyticsPayload;

            if (resolvedDateQuery.periods.length === 2) {
              const [periodSpecA, periodSpecB] = resolvedDateQuery.periods;
              const [rawA, rawB] = await Promise.all([
                fetchRangeCached(periodSpecA.startMs, periodSpecA.endMs),
                fetchRangeCached(periodSpecB.startMs, periodSpecB.endMs),
              ]);
              const summaryA = computePeriodAnalytics(periodSpecA, rawA);
              const summaryB = computePeriodAnalytics(periodSpecB, rawB);
              dateAnalytics = buildComparisonAnalytics(summaryA, summaryB);
            } else {
              const periodSpec = resolvedDateQuery.periods[0];
              const raw = await fetchRangeCached(periodSpec.startMs, periodSpec.endMs);
              const summary = computePeriodAnalytics(periodSpec, raw);
              dateAnalytics = {
                reportType:
                  resolvedDateQuery.reportType === 'comparison'
                    ? 'range'
                    : resolvedDateQuery.reportType,
                timezone: summary.timezone,
                period: summary,
              };
            }

            requestBody.dateAnalytics = dateAnalytics;
            requestBody.mode = 'shop';

            // Only load full shop snapshot if the question also asks for stock, udhaar, or bill drafting
            if (resolvedDateQuery.needsInventoryContext) {
              const currentData = dataset ?? (await loadShopData());
              if (currentData) {
                requestBody.shopContext = buildShopContext(currentData);
              }
            }
          } else {
            const currentData = dataset ?? (await loadShopData());
            if (!currentData) {
              throw new Error('Could not load your shop data right now. Please try again.');
            }
            requestBody.shopContext = buildShopContext(currentData);
          }
        }

        const res = await fetchAssistantWithAuth(
          '/api/assistant/chat',
          requestBody,
          CHAT_TIMEOUT_MS,
          chatAbortRef
        );

        const payload = (await res.json().catch(() => ({}))) as {
          reply?: string;
          action?: AssistantAction;
          error?: string;
          code?: string;
        };

        if (
          res.status === 401 &&
          (payload.code === 'AUTH_MISSING' || payload.code === 'AUTH_INVALID')
        ) {
          throw new Error(
            'Your sign-in session could not be verified. Please refresh the app or sign in again to continue using the AI Assistant.'
          );
        }
        if (!res.ok) {
          throw new Error(payload.error || 'Unable to get assistant reply.');
        }

        const replyText = payload.reply?.trim() || 'No reply received.';
        const botTurn: ChatTurn = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: replyText,
          timestampMs: Date.now(),
          action: payload.action?.type === 'prepare_bill' ? payload.action : { type: 'none' },
        };
        setMessages((prev) => [...prev, botTurn]);
        setVoiceState('ready');
        setStatusMessage('Ready');
        void speakReply(replyText);
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const msg = isAbort
          ? 'The assistant took too long to respond. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Something went wrong.';
        setVoiceState('error');
        setStatusMessage(msg);
        showToast(msg, 'error');
      } finally {
        inFlightRef.current = false;
      }
    },
    [
      buildShopContext,
      dataset,
      fetchAssistantWithAuth,
      fetchRangeCached,
      firebaseUser,
      language,
      loadShopData,
      messages,
      resolveDateQueryWithAi,
      shop,
      showToast,
      speakReply,
      stopAllAudio,
      stopListening,
      userProfile?.ownerName,
    ]
  );

  const startListening = async () => {
    if (isNativeAndroid()) {
      stopAllAudio();
      stopListening();
      try {
        const availability = await SpeechRecognition.available();
        if (!availability.available) {
          throw new Error('Speech recognition service is unavailable.');
        }
        const permission = await SpeechRecognition.requestPermissions();
        if (permission.speechRecognition !== 'granted') {
          setVoiceState('error');
          setStatusMessage('Microphone permission denied. Allow permission in Android settings.');
          return;
        }
        setVoiceState('listening');
        setStatusMessage('Listening... Speak now');
        const result = await SpeechRecognition.start({
          language: language === 'en' ? 'en-IN' : 'hi-IN',
          maxResults: 1,
          partialResults: false,
          popup: false,
        });
        const transcript = result.matches?.[0]?.trim();
        if (transcript) {
          setInterimTranscript(transcript);
          setVoiceState('processing');
          sendQuestion(transcript);
        } else {
          setVoiceState('ready');
          setStatusMessage('No speech detected. Tap the mic and try again.');
        }
      } catch (error) {
        setVoiceState('error');
        setStatusMessage(error instanceof Error
          ? `Voice input failed: ${error.message}`
          : 'Could not start microphone. Please try again.');
      }
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechSupported(false);
      setVoiceState('error');
      setStatusMessage('Voice input is not supported in this browser. Type your question below.');
      inputRef.current?.focus();
      return;
    }

    stopAllAudio();
    stopListening();

    const recognition = new Ctor();
    recognition.lang = language === 'en' ? 'en-IN' : 'hi-IN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let finalTranscript = '';

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const part = result[0]?.transcript || '';
        if (result.isFinal) {
          finalTranscript += ` ${part}`;
        } else {
          interim += ` ${part}`;
        }
      }
      setInterimTranscript((finalTranscript + ' ' + interim).trim());
    };

    recognition.onerror = (event) => {
      recognitionRef.current = null;
      setInterimTranscript('');
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setVoiceState('error');
        setStatusMessage('Microphone permission denied. Allow mic access or type below.');
      } else if (event.error === 'no-speech') {
        setVoiceState('ready');
        setStatusMessage('No speech detected. Tap the mic and try again.');
      } else {
        setVoiceState('error');
        setStatusMessage(`Mic error (${event.error}). You can type your question below.`);
      }
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      const text = finalTranscript.trim();
      setInterimTranscript('');
      if (text) {
        sendQuestion(text);
      } else {
        setVoiceState((prev) => (prev === 'listening' ? 'ready' : prev));
        setStatusMessage((prev) =>
          prev === 'Listening... Speak now' ? 'Ready. Tap mic to speak.' : prev
        );
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setVoiceState('listening');
      setStatusMessage('Listening... Speak now');
    } catch {
      recognitionRef.current = null;
      setVoiceState('error');
      setStatusMessage('Could not start microphone. Please try again.');
    }
  };

  const handleMicButton = () => {
    if (voiceState === 'listening') {
      stopListening();
      setVoiceState('ready');
      setStatusMessage('Ready');
      return;
    }
    if (voiceState === 'speaking') {
      stopAllAudio();
      setVoiceState('ready');
      setStatusMessage('Speech stopped. Ready.');
      return;
    }
    if (voiceState === 'processing') return;
    startListening();
  };

  const handleConfirmAction = (turnId: string, action: AssistantAction) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === turnId ? { ...m, actionHandled: true } : m))
    );
    onPrepareBill({
      productName: action.productName,
      quantity: action.quantity || 1,
      customerName: action.customerName,
    });
  };

  const handleDismissAction = (turnId: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === turnId ? { ...m, actionHandled: true } : m))
    );
  };

  const quickSummary = useMemo(() => {
    if (!dataset) return null;
    const todayKey = todayIstDateKey();
    const today = getIstDayBounds(todayKey, todayKey);
    const todaySales = roundMoney(
      dataset.bills
        .filter((b) => b.createdAtMs >= today.startMs && b.createdAtMs <= today.endMs)
        .reduce((s, b) => s + b.grandTotal, 0)
    );
    const pendingUdhaar = roundMoney(
      dataset.bills.reduce((s, b) => s + Math.max(0, b.remainingBalance), 0)
    );
    const lowStock = dataset.products.filter((p) => !p.isArchived && p.stockQty <= p.minStockAlert).length;
    return { todaySales, pendingUdhaar, lowStock };
  }, [dataset]);

  const sym = shop?.currencySymbol || '₹';

  const stateBadgeLabel: Record<VoiceState, string> = {
    ready: 'Ready',
    listening: 'Listening',
    processing: 'Thinking',
    speaking: 'Speaking',
    error: 'Error',
  };

  const stateBadgeStyle: Record<VoiceState, string> = {
    ready: 'text-emerald-700 dark:text-emerald-400',
    listening: 'text-rose-700 dark:text-rose-400',
    processing: 'text-[#8c6910] dark:text-[#f2dda0]',
    speaking: 'text-[#9a7412] dark:text-[#e8c96b]',
    error: 'text-red-700 dark:text-red-400',
  };

  return (
    <div className="max-w-3xl mx-auto flex flex-col gap-4 pb-6">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BrandLogo variant="mark" size="md" alt="BETU AI" />
          <div>
            <h2 className="font-display font-bold text-xl tracking-tight text-[#14151a] dark:text-white">
              BETU <span className="text-gold-metallic">AI</span>
            </h2>
            <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5] mt-0.5">
              Dukaan Manager · Powered by BETU AI · {stateBadgeLabel[voiceState]}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg dm-card p-0.5">
            {([
              { id: 'hinglish', label: 'Hinglish' },
              { id: 'hi', label: 'हिन्दी' },
              { id: 'en', label: 'English' },
            ] as const).map((lang) => (
              <button
                key={lang.id}
                type="button"
                onClick={() => setLanguage(lang.id)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition ${
                  language === lang.id
                    ? 'btn-royal-gold'
                    : 'text-[#5a5e6b] dark:text-[#a6aab5] hover:text-[#14151a] dark:hover:text-white'
                }`}
              >
                {lang.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              if (autoSpeak) stopAllAudio();
              setAutoSpeak((v) => !v);
            }}
            className="p-2 rounded-lg dm-card text-[#5a5e6b] dark:text-[#d4af37] hover:border-[#9a7412]/50 dark:hover:border-[#d4af37]/50 transition"
            title={autoSpeak ? 'Mute voice replies' : 'Enable voice replies'}
            aria-label={autoSpeak ? 'Mute voice replies' : 'Enable voice replies'}
          >
            {autoSpeak ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={loadShopData}
            disabled={loadingData}
            className="p-2 rounded-lg dm-card text-[#5a5e6b] dark:text-[#d4af37] hover:border-[#9a7412]/50 dark:hover:border-[#d4af37]/50 disabled:opacity-50 transition"
            title="Refresh live shop data"
            aria-label="Refresh live shop data"
          >
            <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Live Snapshot Strip */}
      {quickSummary && (
        <div className="dm-card rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
          <span className="text-[#5a5e6b] dark:text-[#a6aab5]">
            Today Sales{' '}
            <strong className="text-[#14151a] dark:text-white font-mono-num tabular-nums ml-1">
              {formatINR(quickSummary.todaySales, sym)}
            </strong>
          </span>
          <span className="text-[#9a7412]/30 dark:text-[#d4af37]/30 hidden sm:inline">·</span>
          <span className="text-[#5a5e6b] dark:text-[#a6aab5]">
            Pending Udhaar{' '}
            <strong className="text-[#8c6910] dark:text-[#f2dda0] font-mono-num tabular-nums ml-1">
              {formatINR(quickSummary.pendingUdhaar, sym)}
            </strong>
          </span>
          <span className="text-[#9a7412]/30 dark:text-[#d4af37]/30 hidden sm:inline">·</span>
          <span className="text-[#5a5e6b] dark:text-[#a6aab5]">
            Low Stock{' '}
            <strong
              className={`font-mono-num tabular-nums ml-1 ${
                quickSummary.lowStock > 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-[#14151a] dark:text-white'
              }`}
            >
              {quickSummary.lowStock}
            </strong>
          </span>
        </div>
      )}

      {/* Push-to-Talk Hub */}
      <div className={`${planTier === 'premium' ? 'dm-card-premium' : 'dm-card'} rounded-2xl p-5 flex flex-col items-center text-center`}>
        <div className="relative flex items-center justify-center">
          {(voiceState === 'ready' || voiceState === 'listening' || voiceState === 'processing') && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute -inset-2 rounded-full border ${
                voiceState === 'listening'
                  ? 'border-rose-500/45 dm-animate-ring'
                  : 'border-[#9a7412]/30 dark:border-[#d4af37]/35 dm-animate-ring'
              }`}
            />
          )}
          <button
            type="button"
            onClick={handleMicButton}
            disabled={voiceState === 'processing'}
            className={`relative w-20 h-20 rounded-full flex items-center justify-center transition focus:outline-none focus:ring-4 ${
              voiceState === 'listening'
                ? 'bg-rose-600 text-white hover:bg-rose-700 focus:ring-rose-200 dark:focus:ring-rose-900'
                : voiceState === 'speaking'
                  ? 'bg-[#c99d24] text-[#090a0d] hover:bg-[#d4af37] focus:ring-[#e8cf82]/60 dark:focus:ring-[#d4af37]/30'
                  : voiceState === 'processing'
                    ? 'btn-royal-gold cursor-wait opacity-90'
                    : 'btn-royal-gold focus:ring-[#e8cf82]/70 dark:focus:ring-[#d4af37]/35'
            }`}
            aria-label={
              voiceState === 'listening'
                ? 'Stop listening'
                : voiceState === 'speaking'
                  ? 'Stop speaking'
                  : 'Start voice question'
            }
          >
            {voiceState === 'processing' ? (
              <Loader2 className="w-8 h-8 animate-spin" />
            ) : voiceState === 'listening' ? (
              <MicOff className="w-8 h-8" />
            ) : voiceState === 'speaking' ? (
              <Square className="w-7 h-7 fill-current" />
            ) : (
              <Mic className="w-8 h-8" />
            )}
          </button>
        </div>

        <p className={`text-sm font-semibold mt-4 ${stateBadgeStyle[voiceState]}`}>
          {stateBadgeLabel[voiceState]}
        </p>
        <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5] mt-0.5 max-w-md">
          {interimTranscript || statusMessage}
        </p>

        {!speechSupported && (
          <div className="mt-3 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Voice recognition unavailable on this browser — type your question below.</span>
          </div>
        )}

        {/* Quick Prompts */}
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {SUGGESTIONS[language].map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={voiceState === 'processing'}
              onClick={() => sendQuestion(prompt)}
              className="px-3 py-1.5 rounded-lg border border-[#9a7412]/22 dark:border-[#d4af37]/22 bg-[#fcfbf8] dark:bg-[#161922] text-xs font-medium text-[#14151a] dark:text-[#e6e8ee] hover:border-[#9a7412]/60 dark:hover:border-[#d4af37]/60 hover:text-[#7c5b0b] dark:hover:text-[#f2dda0] transition disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation Thread */}
      <div className="dm-card rounded-2xl p-4 space-y-3 min-h-[220px] lg:max-h-[420px] lg:overflow-y-auto">
        {messages.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#5a5e6b] dark:text-[#a6aab5]">
            Ask BETU AI about today&apos;s sales, any past date report, pending udhaar, low stock items, or say &ldquo;Prepare a bill for 2 kg sugar&rdquo;.
          </div>
        ) : (
          messages.map((turn) => (
            <div
              key={turn.id}
              className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  turn.role === 'user'
                    ? 'btn-royal-gold font-medium rounded-br-sm'
                    : 'bg-[#f4f1ea] dark:bg-[#171a24] border border-[#9a7412]/16 dark:border-[#d4af37]/16 text-[#14151a] dark:text-[#f5f6f8] rounded-bl-sm'
                }`}
              >
                <p>{turn.text}</p>
                {turn.role === 'assistant' && (
                  <button
                    type="button"
                    onClick={() => speakReply(turn.text)}
                    className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#5a5e6b] dark:text-[#a6aab5] hover:text-[#8c6910] dark:hover:text-[#f2dda0]"
                  >
                    <Volume2 className="w-3 h-3" />
                    Replay
                  </button>
                )}
              </div>

              {turn.role === 'assistant' &&
                turn.action?.type === 'prepare_bill' &&
                !turn.actionHandled && (
                  <div className="mt-2 max-w-[85%] rounded-xl border border-[#9a7412]/35 dark:border-[#d4af37]/35 bg-[#faf5e8] dark:bg-[#1a1811] p-3 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-[#7c5b0b] dark:text-[#f2dda0]">
                      <ReceiptIndianRupee className="w-4 h-4 shrink-0" />
                      <span>Confirm Bill Draft</span>
                    </div>
                    <p className="text-[#5d470e] dark:text-[#e2d4ad] mt-1">
                      {turn.action.summary ||
                        `Open Billing with ${turn.action.quantity || 1} × ${turn.action.productName || 'selected item'}${
                          turn.action.customerName ? ` for ${turn.action.customerName}` : ''
                        }.`}
                    </p>
                    <div className="flex items-center gap-2 mt-2.5">
                      <button
                        type="button"
                        onClick={() => handleConfirmAction(turn.id, turn.action!)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg btn-royal-gold"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Open Billing
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDismissAction(turn.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#9a7412]/30 dark:border-[#d4af37]/30 text-[#14151a] dark:text-[#e6e8ee] hover:bg-white dark:hover:bg-[#161922]"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
            </div>
          ))
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Text Input Fallback */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion(inputText);
        }}
        className="flex items-center gap-2"
      >
        <input
          ref={inputRef}
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={
            language === 'hi'
              ? 'अपना सवाल यहाँ लिखें...'
              : language === 'hinglish'
                ? 'Apna sawaal yahan likhein...'
                : 'Ask BETU AI about your shop...'
          }
          disabled={voiceState === 'processing'}
          className="flex-1 h-11 px-3.5 rounded-xl border border-[#9a7412]/25 dark:border-[#d4af37]/25 bg-white dark:bg-[#101218] text-sm text-[#14151a] dark:text-white placeholder:text-[#7c808c] dark:placeholder:text-[#7e8391] focus:outline-none focus:ring-2 focus:ring-[#c99d24]/50 dark:focus:ring-[#d4af37]/50"
        />
        <button
          type="submit"
          disabled={!inputText.trim() || voiceState === 'processing'}
          className="h-11 px-4 rounded-xl btn-royal-gold text-sm inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Ask</span>
        </button>
      </form>
    </div>
  );
};
