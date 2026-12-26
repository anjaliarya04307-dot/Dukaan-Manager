import type { Bill, BillItem, Expense, Payment, Purchase } from '../types/models';
import { roundMoney } from './format';

export const IST_TIME_ZONE = 'Asia/Kolkata';
export const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30 (no DST in India)
const DAY_MS = 86_400_000;

export type AnalyticsReportType =
  | 'single'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'range'
  | 'comparison';

export interface DatePeriodSpec {
  label: string;
  startDate: string; // YYYY-MM-DD in Asia/Kolkata
  endDate: string;   // YYYY-MM-DD in Asia/Kolkata
  startMs: number;
  endMs: number;
}

export interface ParsedDateQuery {
  reportType: AnalyticsReportType;
  periods: DatePeriodSpec[];
  needsInventoryContext: boolean;
  source: 'local' | 'ai';
}

export interface AnalyticsRangeInput {
  bills: Bill[];
  billItems: BillItem[];
  payments: Payment[];
  expenses: Expense[];
  purchases: Purchase[];
  truncated?: boolean;
}

export interface PeriodAnalyticsSummary {
  label: string;
  startDate: string;
  endDate: string;
  daysInPeriod: number;
  timezone: typeof IST_TIME_ZONE;
  hasData: boolean;
  truncated: boolean;
  salesRevenue: number;
  subtotal: number;
  discounts: number;
  taxCollected: number;
  netSalesExTax: number;
  ordersCount: number;
  billsCount: number;
  averageOrderValue: number;
  paidOnBills: number;
  unpaidFromBills: number;
  paymentStatusBreakdown: {
    paid: number;
    partial: number;
    unpaid: number;
  };
  collectionsReceived: number;
  receivedTransactionCount: number;
  outgoingPaid: number;
  outgoingTransactionCount: number;
  paymentMethodBreakdown: Record<string, number>;
  purchasesTotal: number;
  purchasesCount: number;
  totalExpenses: number;
  expensesCount: number;
  expenseCategories: Array<{ category: string; amount: number; count: number }>;
  totalTransactions: number;
  costOfGoodsSold: number | null;
  grossProfit: number | null;
  netProfit: number | null;
  profitDataComplete: boolean;
  missingCostItemCount: number;
  profitNote?: string;
  topProducts: Array<{
    productName: string;
    quantity: number;
    revenue: number;
    profit: number;
  }>;
  dailyBreakdown?: Array<{
    date: string;
    salesRevenue: number;
    ordersCount: number;
    expenses: number;
    collectionsReceived: number;
  }>;
  monthlyBreakdown?: Array<{
    month: string;
    salesRevenue: number;
    ordersCount: number;
    expenses: number;
    collectionsReceived: number;
  }>;
}

export interface MetricDelta {
  current: number | null;
  previous: number | null;
  diff: number | null;
  percentChange: number | null;
}

export interface ComparisonAnalyticsPayload {
  reportType: 'comparison';
  timezone: typeof IST_TIME_ZONE;
  periodA: PeriodAnalyticsSummary;
  periodB: PeriodAnalyticsSummary;
  delta: {
    salesRevenue: MetricDelta;
    ordersCount: MetricDelta;
    averageOrderValue: MetricDelta;
    grossProfit: MetricDelta;
    netProfit: MetricDelta;
    totalExpenses: MetricDelta;
    collectionsReceived: MetricDelta;
    unpaidFromBills: MetricDelta;
  };
}

export interface SingleOrRangeAnalyticsPayload {
  reportType: Exclude<AnalyticsReportType, 'comparison'>;
  timezone: typeof IST_TIME_ZONE;
  period: PeriodAnalyticsSummary;
}

export type DateAnalyticsPayload =
  | SingleOrRangeAnalyticsPayload
  | ComparisonAnalyticsPayload;

// ── IST Calendar Helpers (Deterministic, Locale-Independent) ────────────────

export interface IstDateParts {
  year: number;
  month: number; // 1..12
  day: number;   // 1..31
}

export function getIstDateParts(ms: number = Date.now()): IstDateParts {
  const shifted = new Date(ms + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

export function formatDateKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseDateKey(dateKey: string): IstDateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function isValidDateKey(dateKey: string): boolean {
  return parseDateKey(dateKey) !== null;
}

export function todayIstDateKey(nowMs: number = Date.now()): string {
  const p = getIstDateParts(nowMs);
  return formatDateKey(p.year, p.month, p.day);
}

export function shiftIstDateKey(dateKey: string, deltaDays: number): string {
  const parts = parseDateKey(dateKey);
  if (!parts) return todayIstDateKey();
  const ms = Date.UTC(parts.year, parts.month - 1, parts.day) + deltaDays * DAY_MS;
  const next = new Date(ms);
  return formatDateKey(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getIstDayBounds(
  startDateKey: string,
  endDateKey: string = startDateKey
): { startMs: number; endMs: number } {
  const s = parseDateKey(startDateKey);
  const e = parseDateKey(endDateKey);
  if (!s || !e) {
    const t = getIstDateParts();
    const startMs = Date.UTC(t.year, t.month - 1, t.day, 0, 0, 0, 0) - IST_OFFSET_MS;
    return { startMs, endMs: startMs + DAY_MS - 1 };
  }
  const rawStart = Date.UTC(s.year, s.month - 1, s.day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const rawEnd = Date.UTC(e.year, e.month - 1, e.day, 23, 59, 59, 999) - IST_OFFSET_MS;
  if (rawStart <= rawEnd) {
    return { startMs: rawStart, endMs: rawEnd };
  }
  // Ensure start <= end if reversed
  const swapStart = Date.UTC(e.year, e.month - 1, e.day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const swapEnd = Date.UTC(s.year, s.month - 1, s.day, 23, 59, 59, 999) - IST_OFFSET_MS;
  return { startMs: swapStart, endMs: swapEnd };
}

export function countDaysInclusive(startDateKey: string, endDateKey: string): number {
  const s = parseDateKey(startDateKey);
  const e = parseDateKey(endDateKey);
  if (!s || !e) return 1;
  const sm = Date.UTC(s.year, s.month - 1, s.day);
  const em = Date.UTC(e.year, e.month - 1, e.day);
  return Math.max(1, Math.round(Math.abs(em - sm) / DAY_MS) + 1);
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatIstDateLabel(dateKey: string): string {
  const p = parseDateKey(dateKey);
  if (!p) return dateKey;
  return `${p.day} ${SHORT_MONTHS[p.month - 1]} ${p.year}`;
}

export function formatIstRangeLabel(startDate: string, endDate: string): string {
  if (startDate === endDate) return formatIstDateLabel(startDate);
  return `${formatIstDateLabel(startDate)} to ${formatIstDateLabel(endDate)}`;
}

export function buildPeriodSpec(startDate: string, endDate: string, customLabel?: string): DatePeriodSpec {
  const safeStart = startDate <= endDate ? startDate : endDate;
  const safeEnd = startDate <= endDate ? endDate : startDate;
  const { startMs, endMs } = getIstDayBounds(safeStart, safeEnd);
  return {
    label: customLabel || formatIstRangeLabel(safeStart, safeEnd),
    startDate: safeStart,
    endDate: safeEnd,
    startMs,
    endMs,
  };
}

export function getIstWeekRange(anchorDateKey: string, weekOffset = 0): { startDate: string; endDate: string } {
  const p = parseDateKey(anchorDateKey) || getIstDateParts();
  const dt = new Date(Date.UTC(p.year, p.month - 1, p.day));
  // ISO week: Monday = 0 .. Sunday = 6
  const dow = (dt.getUTCDay() + 6) % 7;
  const monday = shiftIstDateKey(anchorDateKey, -dow + weekOffset * 7);
  const sunday = shiftIstDateKey(monday, 6);
  return { startDate: monday, endDate: sunday };
}

export function getIstMonthRange(year: number, month: number): { startDate: string; endDate: string } {
  const safeMonth = Math.min(12, Math.max(1, month));
  const lastDay = getDaysInMonth(year, safeMonth);
  return {
    startDate: formatDateKey(year, safeMonth, 1),
    endDate: formatDateKey(year, safeMonth, lastDay),
  };
}

export function getIstYearRange(year: number): { startDate: string; endDate: string } {
  return {
    startDate: formatDateKey(year, 1, 1),
    endDate: formatDateKey(year, 12, 31),
  };
}

export function getIstDateKeyFromMs(ms: number): string {
  const p = getIstDateParts(ms);
  return formatDateKey(p.year, p.month, p.day);
}

// ── Natural Language Date Parser (English / Hinglish / Hindi) ───────────────

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1, janwari: 1, 'जनवरी': 1,
  feb: 2, february: 2, farwari: 2, farvari: 2, 'फ़रवरी': 2, 'फरवरी': 2,
  mar: 3, march: 3, 'मार्च': 3,
  apr: 4, april: 4, aprail: 4, 'अप्रैल': 4,
  may: 5, mai: 5, 'मई': 5,
  jun: 6, june: 6, joon: 6, 'जून': 6,
  jul: 7, july: 7, julai: 7, 'जुलाई': 7,
  aug: 8, august: 8, agast: 8, 'अगस्त': 8,
  sep: 9, sept: 9, september: 9, sitambar: 9, 'सितंबर': 9, 'सितम्बर': 9,
  oct: 10, october: 10, aktubar: 10, 'अक्टूबर': 10, 'अक्तूबर': 10,
  nov: 11, november: 11, navambar: 11, 'नवंबर': 11, 'नवम्बर': 11,
  dec: 12, december: 12, disambar: 12, 'दिसंबर': 12, 'दिसम्बर': 12,
};

const MONTH_NAMES_PATTERN = Object.keys(MONTH_MAP)
  .sort((a, b) => b.length - a.length)
  .map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');

function normalizeYear(rawYear: number | undefined, month: number, day: number, todayParts: IstDateParts): number {
  if (rawYear !== undefined && Number.isFinite(rawYear)) {
    if (rawYear < 100) return rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear;
    return rawYear;
  }
  const todayKey = formatDateKey(todayParts.year, todayParts.month, todayParts.day);
  const candidate = formatDateKey(todayParts.year, month, day);
  // If a named date without year is in the future relative to today, assume last year (historical query)
  return candidate > todayKey ? todayParts.year - 1 : todayParts.year;
}

function normalizeMonthYear(rawYear: number | undefined, month: number, todayParts: IstDateParts): number {
  if (rawYear !== undefined && Number.isFinite(rawYear)) {
    if (rawYear < 100) return rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear;
    return rawYear;
  }
  return month > todayParts.month ? todayParts.year - 1 : todayParts.year;
}

const INVENTORY_OR_LEDGER_REGEX =
  /\b(low\s*stock|stock|inventory|product\s*list|udhaar|udhar|debtor|debtors|supplier\s*list|payable|pending\s*udhaar|banao|prepare\s*a?\s*bill|create\s*bill|make\s*bill)\b|स्टॉक|उधार|बिल बनाओ/i;

const DATE_CUE_REGEX =
  new RegExp(
    `\\b(yesterday|today|day before|parso|parson|kal|aaj|last|past|previous|pichle|pichla|pichli|this|is|current|week|hafta|hafte|saptah|month|mahina|mahine|maheene|year|saal|fy|quarter|q[1-4]|diwali|holi|eid|navratri|tarikh|tareekh|date|between|from|compare|comparison|versus|vs|tulna|ago|pehle|pahle|days?|din|mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday|somwar|mangalwar|budhwar|guruwar|shukrawar|shaniwar|raviwar|${MONTH_NAMES_PATTERN})\\b|\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/.\\-]\\d{1,2}(?:[/.\\-]\\d{2,4})?|\\b20\\d{2}\\b|आज|कल|परसों|पिछले|पिछला|इस|हफ्ते|सप्ताह|महीने|महीना|साल|तारीख|तुलना|बनाम|पहले|दिन`,
    'i'
  );

export function hasDateCue(message: string): boolean {
  return DATE_CUE_REGEX.test(message);
}

interface SimpleSpanMatch {
  startDate: string;
  endDate: string;
  label: string;
  reportType: Exclude<AnalyticsReportType, 'comparison'>;
  index: number;
  length: number;
}

function tryParseSingleDateFragment(fragment: string, todayParts: IstDateParts): SimpleSpanMatch | null {
  const s = fragment.trim().replace(/\s+/g, ' ');
  if (!s) return null;
  const todayKey = formatDateKey(todayParts.year, todayParts.month, todayParts.day);

  // Relative phrases (single period)
  if (/^(today|aaj|आज)$/i.test(s)) {
    return {
      startDate: todayKey,
      endDate: todayKey,
      label: `Today (${formatIstDateLabel(todayKey)})`,
      reportType: 'daily',
      index: 0,
      length: s.length,
    };
  }
  if (/^(yesterday|beeta\s+kal|pichla?\s+kal|kal|बीता\s+कल|कल)$/i.test(s)) {
    const y = shiftIstDateKey(todayKey, -1);
    return {
      startDate: y,
      endDate: y,
      label: `Yesterday (${formatIstDateLabel(y)})`,
      reportType: 'daily',
      index: 0,
      length: s.length,
    };
  }
  if (/^(day\s+before\s+yesterday|parso|parson|परसों)$/i.test(s)) {
    const d = shiftIstDateKey(todayKey, -2);
    return {
      startDate: d,
      endDate: d,
      label: formatIstDateLabel(d),
      reportType: 'daily',
      index: 0,
      length: s.length,
    };
  }
  if (/^(this\s+week|is\s+hafte|is\s+saptah|इस\s+हफ्ते|इस\s+सप्ताह)$/i.test(s)) {
    const wk = getIstWeekRange(todayKey, 0);
    const endCap = wk.endDate > todayKey ? todayKey : wk.endDate;
    return {
      startDate: wk.startDate,
      endDate: endCap,
      label: `This week (${formatIstRangeLabel(wk.startDate, endCap)})`,
      reportType: 'weekly',
      index: 0,
      length: s.length,
    };
  }
  if (/^(last\s+week|previous\s+week|pichle\s+hafte|pichla\s+hafta|pichle\s+saptah|पिछले\s+हफ्ते|पिछले\s+सप्ताह)$/i.test(s)) {
    const wk = getIstWeekRange(todayKey, -1);
    return {
      startDate: wk.startDate,
      endDate: wk.endDate,
      label: `Last week (${formatIstRangeLabel(wk.startDate, wk.endDate)})`,
      reportType: 'weekly',
      index: 0,
      length: s.length,
    };
  }
  if (/^(this\s+month|is\s+mahine|is\s+maheene|इस\s+महीने)$/i.test(s)) {
    const mr = getIstMonthRange(todayParts.year, todayParts.month);
    return {
      startDate: mr.startDate,
      endDate: todayKey,
      label: `This month (${formatIstRangeLabel(mr.startDate, todayKey)})`,
      reportType: 'monthly',
      index: 0,
      length: s.length,
    };
  }
  if (/^(last\s+month|previous\s+month|pichle\s+mahine|pichla\s+mahina|pichle\s+maheene|पिछले\s+महीने|पिछला\s+महीना)$/i.test(s)) {
    const pmYear = todayParts.month === 1 ? todayParts.year - 1 : todayParts.year;
    const pmMonth = todayParts.month === 1 ? 12 : todayParts.month - 1;
    const mr = getIstMonthRange(pmYear, pmMonth);
    return {
      startDate: mr.startDate,
      endDate: mr.endDate,
      label: `${SHORT_MONTHS[pmMonth - 1]} ${pmYear}`,
      reportType: 'monthly',
      index: 0,
      length: s.length,
    };
  }
  if (/^(this\s+year|is\s+saal|इस\s+साल)$/i.test(s)) {
    const start = formatDateKey(todayParts.year, 1, 1);
    return {
      startDate: start,
      endDate: todayKey,
      label: `Year ${todayParts.year} (${formatIstRangeLabel(start, todayKey)})`,
      reportType: 'yearly',
      index: 0,
      length: s.length,
    };
  }
  if (/^(last\s+year|previous\s+year|pichle\s+saal|pichla\s+saal|पिछले\s+साल)$/i.test(s)) {
    const yr = getIstYearRange(todayParts.year - 1);
    return {
      startDate: yr.startDate,
      endDate: yr.endDate,
      label: `Year ${todayParts.year - 1}`,
      reportType: 'yearly',
      index: 0,
      length: s.length,
    };
  }

  // Last N days
  const lastDays = /^(?:last|past|pichle|पिछले)\s+(\d{1,3})\s*(?:days?|din|दिन)$/i.exec(s);
  if (lastDays) {
    const n = Math.min(365, Math.max(1, Number(lastDays[1])));
    const start = shiftIstDateKey(todayKey, -(n - 1));
    return {
      startDate: start,
      endDate: todayKey,
      label: `Last ${n} days (${formatIstRangeLabel(start, todayKey)})`,
      reportType: 'range',
      index: 0,
      length: s.length,
    };
  }

  // N days ago
  const daysAgo = /^(\d{1,3})\s*(?:days?\s+ago|din\s+pehle|din\s+pahle|दिन\s+पहले)$/i.exec(s);
  if (daysAgo) {
    const n = Math.min(3650, Math.max(0, Number(daysAgo[1])));
    const d = shiftIstDateKey(todayKey, -n);
    return {
      startDate: d,
      endDate: d,
      label: formatIstDateLabel(d),
      reportType: 'single',
      index: 0,
      length: s.length,
    };
  }

  // FY 2025-26 or FY 2025-2026
  const fyMatch = /\bfy\s*(\d{4})\s*[-/]\s*(\d{2,4})\b/i.exec(s);
  if (fyMatch) {
    const startYear = Number(fyMatch[1]);
    const endYearRaw = Number(fyMatch[2]);
    const endYear = endYearRaw < 100 ? Math.floor(startYear / 100) * 100 + endYearRaw : endYearRaw;
    if (endYear === startYear + 1) {
      return {
        startDate: formatDateKey(startYear, 4, 1),
        endDate: formatDateKey(endYear, 3, 31),
        label: `FY ${startYear}-${String(endYear).slice(-2)}`,
        reportType: 'yearly',
        index: fyMatch.index,
        length: fyMatch[0].length,
      };
    }
  }

  // ISO YYYY-MM-DD
  const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(s);
  if (iso) {
    const dk = formatDateKey(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (isValidDateKey(dk)) {
      return {
        startDate: dk,
        endDate: dk,
        label: formatIstDateLabel(dk),
        reportType: 'single',
        index: iso.index,
        length: iso[0].length,
      };
    }
  }

  // YYYY-MM or MM-YYYY monthly shorthand (must run before dmy and yOnly; avoid matching inside full dates)
  const ym = /(?<![\d/-])(20\d{2})[-/](0?[1-9]|1[0-2])(?![\d/-])/.exec(s);
  if (ym) {
    const year = Number(ym[1]);
    const month = Number(ym[2]);
    const mr = getIstMonthRange(year, month);
    return {
      startDate: mr.startDate,
      endDate: mr.endDate,
      label: `${SHORT_MONTHS[month - 1]} ${year}`,
      reportType: 'monthly',
      index: ym.index,
      length: ym[0].length,
    };
  }
  const my = /(?<![\d/-])(0?[1-9]|1[0-2])[-/](20\d{2})(?![\d/-])/.exec(s);
  if (my) {
    const month = Number(my[1]);
    const year = Number(my[2]);
    const mr = getIstMonthRange(year, month);
    return {
      startDate: mr.startDate,
      endDate: mr.endDate,
      label: `${SHORT_MONTHS[month - 1]} ${year}`,
      reportType: 'monthly',
      index: my.index,
      length: my[0].length,
    };
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (Indian day-first convention)
  const dmy = /\b(\d{1,2})[/.\\-](\d{1,2})(?:[/.\\-](\d{2,4}))?\b/.exec(s);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const year = normalizeYear(dmy[3] ? Number(dmy[3]) : undefined, month, day, todayParts);
      const dk = formatDateKey(year, month, day);
      if (isValidDateKey(dk)) {
        return {
          startDate: dk,
          endDate: dk,
          label: formatIstDateLabel(dk),
          reportType: 'single',
          index: dmy.index,
          length: dmy[0].length,
        };
      }
    }
  }

  // "15 November 2026" / "15th Nov" / "15 नवंबर 2026"
  const dmName = new RegExp(
    `(?:^|\\s)(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_NAMES_PATTERN})(?:[\\s,]+(20\\d{2}|\\d{2}))?(?=\\s|$|[,?.!])`,
    'i'
  ).exec(s);
  if (dmName) {
    const day = Number(dmName[1]);
    const month = MONTH_MAP[dmName[2].toLowerCase()];
    if (month && day >= 1 && day <= 31) {
      const year = normalizeYear(dmName[3] ? Number(dmName[3]) : undefined, month, day, todayParts);
      const dk = formatDateKey(year, month, day);
      if (isValidDateKey(dk)) {
        return {
          startDate: dk,
          endDate: dk,
          label: formatIstDateLabel(dk),
          reportType: 'single',
          index: dmName.index,
          length: dmName[0].length,
        };
      }
    }
  }

  // "November 15, 2026" / "Nov 15"
  const mdName = new RegExp(
    `(?:^|\\s)(${MONTH_NAMES_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:[\\s,]+(20\\d{2}))?(?=\\s|$|[,?.!])`,
    'i'
  ).exec(s);
  if (mdName) {
    const month = MONTH_MAP[mdName[1].toLowerCase()];
    const day = Number(mdName[2]);
    if (month && day >= 1 && day <= 31) {
      const year = normalizeYear(mdName[3] ? Number(mdName[3]) : undefined, month, day, todayParts);
      const dk = formatDateKey(year, month, day);
      if (isValidDateKey(dk)) {
        return {
          startDate: dk,
          endDate: dk,
          label: formatIstDateLabel(dk),
          reportType: 'single',
          index: mdName.index,
          length: mdName[0].length,
        };
      }
    }
  }

  // Named month ("November 2026", "Nov", "नवंबर 2026")
  const mOnly = new RegExp(
    `(?:^|\\s)(${MONTH_NAMES_PATTERN})(?:[\\s,]+(20\\d{2}))?(?=\\s|$|[,?.!])`,
    'i'
  ).exec(s);
  if (mOnly) {
    const month = MONTH_MAP[mOnly[1].toLowerCase()];
    if (month) {
      const year = normalizeMonthYear(mOnly[2] ? Number(mOnly[2]) : undefined, month, todayParts);
      const mr = getIstMonthRange(year, month);
      return {
        startDate: mr.startDate,
        endDate: mr.endDate,
        label: `${SHORT_MONTHS[month - 1]} ${year}`,
        reportType: 'monthly',
        index: mOnly.index,
        length: mOnly[0].length,
      };
    }
  }

  // Bare 4-digit year ("2025", "year 2024", "saal 2025")
  const yOnly = /\b(?:year\s+|saal\s+|साल\s+)?(20\d{2})\b/i.exec(s);
  if (yOnly) {
    const year = Number(yOnly[1]);
    if (year >= 2000 && year <= 2100) {
      const yr = getIstYearRange(year);
      return {
        startDate: yr.startDate,
        endDate: yr.endDate,
        label: `Year ${year}`,
        reportType: 'yearly',
        index: yOnly.index,
        length: yOnly[0].length,
      };
    }
  }

  // "15 tarikh" / "15 तारीख" (day of current month, or previous month if future)
  const tarikh = /\b(\d{1,2})\s*(?:tarikh|tareekh|तारीख)\b/i.exec(s);
  if (tarikh) {
    const day = Number(tarikh[1]);
    if (day >= 1 && day <= 31) {
      let y = todayParts.year;
      let m = todayParts.month;
      if (day > todayParts.day) {
        if (m === 1) { m = 12; y -= 1; } else { m -= 1; }
      }
      const dk = formatDateKey(y, m, Math.min(day, getDaysInMonth(y, m)));
      if (isValidDateKey(dk)) {
        return {
          startDate: dk,
          endDate: dk,
          label: formatIstDateLabel(dk),
          reportType: 'single',
          index: tarikh.index,
          length: tarikh[0].length,
        };
      }
    }
  }

  return null;
}

function cleanComparisonNoise(raw: string): string {
  return raw
    .replace(/\b(compare|comparison|sales?|revenue|profit|expenses?|orders?|bills?|report|reports|summary|bikri|munafa|kharch|ki|ka|ke|mein|me|of|for|the|between|tulna|batao|bataye|bataiye|kitni|kitna|hua|hui|tha|thi|show|give|tell|please)\b/gi, ' ')
    .replace(/(बिक्री|मुनाफा|खर्च|रिपोर्ट|की|का|के|में|तुलना|बताओ|बताइए|कितनी|कितना|हुआ|हुई|था|थी)/g, ' ')
    .replace(/[?!.,।]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseDateAnalyticsQuery(
  rawMessage: string,
  nowMs: number = Date.now()
): ParsedDateQuery | null {
  const message = rawMessage.trim();
  if (!message) return null;

  const todayParts = getIstDateParts(nowMs);
  const todayKey = formatDateKey(todayParts.year, todayParts.month, todayParts.day);
  const needsInventoryContext = INVENTORY_OR_LEDGER_REGEX.test(message);

  // 1) Check comparison shortcuts & explicit two-period comparisons
  const isCompareText = /\b(compare|comparison|vs\.?|versus|difference|diff|tulna|better)\b|तुलना|बनाम|अंतर/i.test(message);

  if (/\b(today\s+(?:vs\.?|versus|and|aur)\s+yesterday|yesterday\s+(?:vs\.?|versus|and|aur)\s+today|aaj\s+(?:vs\.?|versus|aur|and)\s+kal|kal\s+(?:vs\.?|versus|aur|and)\s+aaj)\b|आज\s+(?:और|बनाम)\s+कल|कल\s+(?:और|बनाम)\s+आज/i.test(message)) {
    const yesterday = shiftIstDateKey(todayKey, -1);
    return {
      reportType: 'comparison',
      periods: [
        buildPeriodSpec(todayKey, todayKey, `Today (${formatIstDateLabel(todayKey)})`),
        buildPeriodSpec(yesterday, yesterday, `Yesterday (${formatIstDateLabel(yesterday)})`),
      ],
      needsInventoryContext,
      source: 'local',
    };
  }

  if (/\b(this\s+week\s+(?:vs\.?|versus|and|aur)\s+last\s+week|last\s+week\s+(?:vs\.?|versus|and|aur)\s+this\s+week|is\s+hafte\s+(?:vs\.?|versus|aur|and)\s+pichle\s+hafte)\b|इस\s+हफ्ते\s+(?:और|बनाम)\s+पिछले\s+हफ्ते/i.test(message)) {
    const thisWk = getIstWeekRange(todayKey, 0);
    const lastWk = getIstWeekRange(todayKey, -1);
    const endCap = thisWk.endDate > todayKey ? todayKey : thisWk.endDate;
    return {
      reportType: 'comparison',
      periods: [
        buildPeriodSpec(thisWk.startDate, endCap, `This week (${formatIstRangeLabel(thisWk.startDate, endCap)})`),
        buildPeriodSpec(lastWk.startDate, lastWk.endDate, `Last week (${formatIstRangeLabel(lastWk.startDate, lastWk.endDate)})`),
      ],
      needsInventoryContext,
      source: 'local',
    };
  }

  if (/\b(this\s+month\s+(?:vs\.?|versus|and|aur)\s+last\s+month|last\s+month\s+(?:vs\.?|versus|and|aur)\s+this\s+month|is\s+mahine\s+(?:vs\.?|versus|aur|and)\s+pichle\s+mahine)\b|इस\s+महीने\s+(?:और|बनाम)\s+पिछले\s+महीने/i.test(message)) {
    const pmYear = todayParts.month === 1 ? todayParts.year - 1 : todayParts.year;
    const pmMonth = todayParts.month === 1 ? 12 : todayParts.month - 1;
    const curMr = getIstMonthRange(todayParts.year, todayParts.month);
    const prevMr = getIstMonthRange(pmYear, pmMonth);
    return {
      reportType: 'comparison',
      periods: [
        buildPeriodSpec(curMr.startDate, todayKey, `This month (${formatIstRangeLabel(curMr.startDate, todayKey)})`),
        buildPeriodSpec(prevMr.startDate, prevMr.endDate, `${SHORT_MONTHS[pmMonth - 1]} ${pmYear}`),
      ],
      needsInventoryContext,
      source: 'local',
    };
  }

  if (/\b(this\s+year\s+(?:vs\.?|versus|and|aur)\s+last\s+year|last\s+year\s+(?:vs\.?|versus|and|aur)\s+this\s+year|is\s+saal\s+(?:vs\.?|versus|aur|and)\s+pichle\s+saal)\b|इस\s+साल\s+(?:और|बनाम)\s+पिछले\s+साल/i.test(message)) {
    const curStart = formatDateKey(todayParts.year, 1, 1);
    const prevYr = getIstYearRange(todayParts.year - 1);
    return {
      reportType: 'comparison',
      periods: [
        buildPeriodSpec(curStart, todayKey, `Year ${todayParts.year} (${formatIstRangeLabel(curStart, todayKey)})`),
        buildPeriodSpec(prevYr.startDate, prevYr.endDate, `Year ${todayParts.year - 1}`),
      ],
      needsInventoryContext,
      source: 'local',
    };
  }

  const isBetweenOrFromRange = /\b(?:from|between)\b/i.test(message);
  if (isCompareText || (!isBetweenOrFromRange && /\b(?:vs\.?|versus|and|aur)\b|बनाम|और/i.test(message))) {
    const splitParts = message.split(/\b(?:vs\.?|versus|with|and|aur)\b|बनाम|और/i);
    if (splitParts.length >= 2) {
      const parsedSides: SimpleSpanMatch[] = [];
      for (const part of splitParts) {
        const cleaned = cleanComparisonNoise(part);
        const match = tryParseSingleDateFragment(cleaned, todayParts);
        if (match) parsedSides.push(match);
      }
      if (parsedSides.length >= 2) {
        const [a, b] = parsedSides;
        return {
          reportType: 'comparison',
          periods: [
            buildPeriodSpec(a.startDate, a.endDate, a.label),
            buildPeriodSpec(b.startDate, b.endDate, b.label),
          ],
          needsInventoryContext,
          source: 'local',
        };
      }
    }
  }

  // 2) Check explicit day-range in same month: "10 to 15 November 2026" / "10 se 15 nov" / "10-15 Nov"
  const sameMonthRange = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:to|se|-|–|से)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_NAMES_PATTERN})(?:[\\s,]+(20\\d{2}))?(?:\\s*(?:tak|तक))?`,
    'i'
  ).exec(message);
  if (sameMonthRange) {
    const d1 = Number(sameMonthRange[1]);
    const d2 = Number(sameMonthRange[2]);
    const month = MONTH_MAP[sameMonthRange[3].toLowerCase()];
    if (month && d1 >= 1 && d1 <= 31 && d2 >= 1 && d2 <= 31) {
      const year = normalizeMonthYear(sameMonthRange[4] ? Number(sameMonthRange[4]) : undefined, month, todayParts);
      const maxD = getDaysInMonth(year, month);
      const s = formatDateKey(year, month, Math.min(d1, d2, maxD));
      const e = formatDateKey(year, month, Math.min(Math.max(d1, d2), maxD));
      return {
        reportType: 'range',
        periods: [buildPeriodSpec(s, e)],
        needsInventoryContext,
        source: 'local',
      };
    }
  }

  // 3) Check explicit two-date range: "<dateA> to <dateB>", "from <dateA> to/and <dateB>", "between <dateA> and <dateB>", "<dateA> se <dateB> tak"
  const rangeSplitRegex = /\b(?:to|se|till|until)\b|\b(?:from|between)\b.+?\band\b|से|तक|–|\s-\s/i;
  if (rangeSplitRegex.test(message)) {
    const rangeMatch = /(?:from\s+|between\s+)?(.+?)\s+(?:to|and|se|till|until|से|–|-)\s+(.+?)(?:\s+(?:tak|तक))?(?:[?.!।]|$)/i.exec(message);
    if (rangeMatch) {
      const leftClean = cleanComparisonNoise(rangeMatch[1]);
      const rightClean = cleanComparisonNoise(rangeMatch[2].replace(/\b(tak|तक)\b/gi, ' '));
      const left = tryParseSingleDateFragment(leftClean, todayParts);
      const right = tryParseSingleDateFragment(rightClean, todayParts);
      if (left && right) {
        return {
          reportType: 'range',
          periods: [buildPeriodSpec(left.startDate, right.endDate)],
          needsInventoryContext,
          source: 'local',
        };
      }
    }
  }

  // 4) Single relative or absolute date/week/month/year inside a full sentence
  const lower = message.toLowerCase();

  // Relative phrases inside a sentence
  const relativeRules: Array<{ regex: RegExp; resolve: () => ParsedDateQuery }> = [
    {
      regex: /\b(day\s+before\s+yesterday|parso|parson)\b|परसों/i,
      resolve: () => {
        const d = shiftIstDateKey(todayKey, -2);
        return { reportType: 'single', periods: [buildPeriodSpec(d, d)], needsInventoryContext, source: 'local' };
      },
    },
    {
      regex: /\b(yesterday|beeta\s+kal|pichla?\s+kal|kal)\b|बीता\s+कल|कल/i,
      resolve: () => {
        const y = shiftIstDateKey(todayKey, -1);
        return { reportType: 'daily', periods: [buildPeriodSpec(y, y, `Yesterday (${formatIstDateLabel(y)})`)], needsInventoryContext, source: 'local' };
      },
    },
    {
      regex: /\b(today|aaj)\b|आज/i,
      resolve: () => ({
        reportType: 'daily',
        periods: [buildPeriodSpec(todayKey, todayKey, `Today (${formatIstDateLabel(todayKey)})`)],
        needsInventoryContext,
        source: 'local',
      }),
    },
    {
      regex: /\b(last\s+week|previous\s+week|pichle\s+hafte|pichla\s+hafta|pichle\s+saptah)\b|पिछले\s+हफ्ते|पिछले\s+सप्ताह/i,
      resolve: () => {
        const wk = getIstWeekRange(todayKey, -1);
        return {
          reportType: 'weekly',
          periods: [buildPeriodSpec(wk.startDate, wk.endDate, `Last week (${formatIstRangeLabel(wk.startDate, wk.endDate)})`)],
          needsInventoryContext,
          source: 'local',
        };
      },
    },
    {
      regex: /\b(this\s+week|is\s+hafte|is\s+saptah|weekly)\b|इस\s+हफ्ते|इस\s+सप्ताह|साप्ताहिक/i,
      resolve: () => {
        const wk = getIstWeekRange(todayKey, 0);
        const endCap = wk.endDate > todayKey ? todayKey : wk.endDate;
        return {
          reportType: 'weekly',
          periods: [buildPeriodSpec(wk.startDate, endCap, `This week (${formatIstRangeLabel(wk.startDate, endCap)})`)],
          needsInventoryContext,
          source: 'local',
        };
      },
    },
    {
      regex: /\b(last\s+month|previous\s+month|pichle\s+mahine|pichla\s+mahina|pichle\s+maheene)\b|पिछले\s+महीने|पिछला\s+महीना/i,
      resolve: () => {
        const pmYear = todayParts.month === 1 ? todayParts.year - 1 : todayParts.year;
        const pmMonth = todayParts.month === 1 ? 12 : todayParts.month - 1;
        const mr = getIstMonthRange(pmYear, pmMonth);
        return {
          reportType: 'monthly',
          periods: [buildPeriodSpec(mr.startDate, mr.endDate, `${SHORT_MONTHS[pmMonth - 1]} ${pmYear}`)],
          needsInventoryContext,
          source: 'local',
        };
      },
    },
    {
      regex: /\b(this\s+month|is\s+mahine|is\s+maheene|monthly)\b|इस\s+महीने|मासिक/i,
      resolve: () => {
        const mr = getIstMonthRange(todayParts.year, todayParts.month);
        return {
          reportType: 'monthly',
          periods: [buildPeriodSpec(mr.startDate, todayKey, `This month (${formatIstRangeLabel(mr.startDate, todayKey)})`)],
          needsInventoryContext,
          source: 'local',
        };
      },
    },
    {
      regex: /\b(last\s+year|previous\s+year|pichle\s+saal|pichla\s+saal)\b|पिछले\s+साल/i,
      resolve: () => {
        const yr = getIstYearRange(todayParts.year - 1);
        return {
          reportType: 'yearly',
          periods: [buildPeriodSpec(yr.startDate, yr.endDate, `Year ${todayParts.year - 1}`)],
          needsInventoryContext,
          source: 'local',
        };
      },
    },
    {
      regex: /\b(this\s+year|is\s+saal|yearly|annual)\b|इस\s+साल|सालाना|वार्षिक/i,
      resolve: () => {
        const start = formatDateKey(todayParts.year, 1, 1);
        return {
          reportType: 'yearly',
          periods: [buildPeriodSpec(start, todayKey, `Year ${todayParts.year} (${formatIstRangeLabel(start, todayKey)})`)],
          needsInventoryContext,
          source: 'local',
        };
      },
    },
  ];

  // Check absolute dates FIRST so "November 2026" or "15/11/2026" isn't shadowed by words like "is"
  const lastDaysInSentence = /(?:last|past|pichle|पिछले)\s+(\d{1,3})\s*(?:days?|din|दिन)/i.exec(message);
  if (lastDaysInSentence) {
    const n = Math.min(365, Math.max(1, Number(lastDaysInSentence[1])));
    const start = shiftIstDateKey(todayKey, -(n - 1));
    return {
      reportType: 'range',
      periods: [buildPeriodSpec(start, todayKey, `Last ${n} days (${formatIstRangeLabel(start, todayKey)})`)],
      needsInventoryContext,
      source: 'local',
    };
  }

  const daysAgoInSentence = /(\d{1,3})\s*(?:days?\s+ago|din\s+pehle|din\s+pahle|दिन\s+पहले)/i.exec(message);
  if (daysAgoInSentence) {
    const n = Math.min(3650, Math.max(0, Number(daysAgoInSentence[1])));
    const d = shiftIstDateKey(todayKey, -n);
    return {
      reportType: 'single',
      periods: [buildPeriodSpec(d, d)],
      needsInventoryContext,
      source: 'local',
    };
  }

  const absInSentence = tryParseSingleDateFragment(
    message.replace(/[?!.,।]+/g, ' '),
    todayParts
  );
  if (absInSentence) {
    return {
      reportType: absInSentence.reportType,
      periods: [buildPeriodSpec(absInSentence.startDate, absInSentence.endDate, absInSentence.label)],
      needsInventoryContext,
      source: 'local',
    };
  }

  for (const rule of relativeRules) {
    if (rule.regex.test(lower) || rule.regex.test(message)) {
      return rule.resolve();
    }
  }

  return null;
}

// ── Exact Aggregation Engine (Grounded Strictly in Provided Records) ────────

function calcDelta(current: number | null, previous: number | null): MetricDelta {
  if (current === null || previous === null) {
    return { current, previous, diff: null, percentChange: null };
  }
  const diff = roundMoney(current - previous);
  const percentChange =
    previous === 0 ? null : roundMoney(((current - previous) / Math.abs(previous)) * 100);
  return { current, previous, diff, percentChange };
}

export function computePeriodAnalytics(
  period: DatePeriodSpec,
  data: AnalyticsRangeInput
): PeriodAnalyticsSummary {
  const bills = data.bills.filter(
    (b) => b.createdAtMs >= period.startMs && b.createdAtMs <= period.endMs
  );
  const billIds = new Set(bills.map((b) => b.id));
  const items = data.billItems.filter((it) => billIds.has(it.billId));
  const payments = data.payments.filter(
    (p) => p.createdAtMs >= period.startMs && p.createdAtMs <= period.endMs
  );
  const expenses = data.expenses.filter(
    (e) => e.createdAtMs >= period.startMs && e.createdAtMs <= period.endMs
  );
  const purchases = data.purchases.filter(
    (po) => po.createdAtMs >= period.startMs && po.createdAtMs <= period.endMs
  );

  const daysInPeriod = countDaysInclusive(period.startDate, period.endDate);
  const hasData =
    bills.length > 0 || payments.length > 0 || expenses.length > 0 || purchases.length > 0;

  const salesRevenue = roundMoney(bills.reduce((s, b) => s + (b.grandTotal || 0), 0));
  const subtotal = roundMoney(bills.reduce((s, b) => s + (b.subtotal || 0), 0));
  const discounts = roundMoney(bills.reduce((s, b) => s + (b.discountAmount || 0), 0));
  const taxCollected = roundMoney(bills.reduce((s, b) => s + (b.taxAmount || 0), 0));
  const netSalesExTax = roundMoney(salesRevenue - taxCollected);
  const paidOnBills = roundMoney(bills.reduce((s, b) => s + (b.amountPaid || 0), 0));
  const unpaidFromBills = roundMoney(bills.reduce((s, b) => s + Math.max(0, b.remainingBalance || 0), 0));
  const averageOrderValue = bills.length > 0 ? roundMoney(salesRevenue / bills.length) : 0;

  const paymentStatusBreakdown = { paid: 0, partial: 0, unpaid: 0 };
  for (const b of bills) {
    if (b.paymentStatus === 'paid') paymentStatusBreakdown.paid += 1;
    else if (b.paymentStatus === 'partial') paymentStatusBreakdown.partial += 1;
    else paymentStatusBreakdown.unpaid += 1;
  }

  const receivedPayments = payments.filter((p) => p.direction === 'received');
  const outgoingPayments = payments.filter((p) => p.direction === 'outgoing');
  const collectionsReceived = roundMoney(receivedPayments.reduce((s, p) => s + (p.amount || 0), 0));
  const outgoingPaid = roundMoney(outgoingPayments.reduce((s, p) => s + (p.amount || 0), 0));

  const paymentMethodBreakdown: Record<string, number> = {};
  for (const p of receivedPayments) {
    const key = p.method || 'other';
    paymentMethodBreakdown[key] = roundMoney((paymentMethodBreakdown[key] || 0) + (p.amount || 0));
  }

  const purchasesTotal = roundMoney(purchases.reduce((s, po) => s + (po.totalAmount || 0), 0));
  const totalExpenses = roundMoney(expenses.reduce((s, ex) => s + (ex.amount || 0), 0));

  const expenseCatMap = new Map<string, { category: string; amount: number; count: number }>();
  for (const ex of expenses) {
    const cat = ex.category || 'General';
    const prev = expenseCatMap.get(cat) || { category: cat, amount: 0, count: 0 };
    prev.amount = roundMoney(prev.amount + (ex.amount || 0));
    prev.count += 1;
    expenseCatMap.set(cat, prev);
  }

  // Exact profit calculation matching ReportsPage.tsx — never invent missing cost snapshots
  let costOfGoodsSold: number | null = 0;
  let grossProfit: number | null = 0;
  let netProfit: number | null = roundMoney(0 - totalExpenses);
  let profitDataComplete = true;
  let missingCostItemCount = 0;
  let profitNote: string | undefined;

  if (bills.length > 0 && items.length === 0) {
    costOfGoodsSold = null;
    grossProfit = null;
    netProfit = null;
    profitDataComplete = false;
    profitNote = 'Item-level cost records are missing for the bills in this period, so profit cannot be calculated accurately.';
  } else if (items.length > 0) {
    const billIdsWithItems = new Set(items.map((it) => it.billId));
    const billsMissingItems = bills.filter((b) => !billIdsWithItems.has(b.id)).length;
    let grossRevExTax = 0;
    let cogs = 0;
    for (const it of items) {
      grossRevExTax += it.lineTotal || 0;
      const costSnapshot = Number(it.purchasePriceSnapshot || 0);
      if (costSnapshot <= 0) missingCostItemCount += 1;
      cogs += (it.quantity || 0) * costSnapshot;
    }
    costOfGoodsSold = roundMoney(cogs);
    grossProfit = roundMoney(grossRevExTax - cogs - discounts);
    netProfit = roundMoney(grossProfit - totalExpenses);
    const notes: string[] = [];
    if (billsMissingItems > 0) {
      profitDataComplete = false;
      notes.push(
        `${billsMissingItems} of ${bills.length} bill(s) are missing item-level cost records, so profit may be incomplete.`
      );
    }
    if (missingCostItemCount > 0) {
      notes.push(
        `${missingCostItemCount} sold item(s) had a ₹0 purchase price snapshot, so profit may be overstated.`
      );
    }
    if (notes.length > 0) {
      profitNote = notes.join(' ');
    }
  }

  // Top products in period
  const prodMap = new Map<string, { productName: string; quantity: number; revenue: number; cost: number; profit: number }>();
  for (const it of items) {
    const prev = prodMap.get(it.productId) || {
      productName: it.productName,
      quantity: 0,
      revenue: 0,
      cost: 0,
      profit: 0,
    };
    const lineCost = roundMoney((it.quantity || 0) * (it.purchasePriceSnapshot || 0));
    prev.quantity = Math.round((prev.quantity + (it.quantity || 0)) * 1000) / 1000;
    prev.revenue = roundMoney(prev.revenue + (it.lineTotal || 0));
    prev.cost = roundMoney(prev.cost + lineCost);
    prev.profit = roundMoney(prev.revenue - prev.cost);
    prodMap.set(it.productId, prev);
  }
  const topProducts = Array.from(prodMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10)
    .map(({ productName, quantity, revenue, profit }) => ({
      productName,
      quantity,
      revenue,
      profit,
    }));

  // Compact breakdowns: daily for <= 31 days (when > 1 day), monthly for > 31 days
  let dailyBreakdown: PeriodAnalyticsSummary['dailyBreakdown'];
  let monthlyBreakdown: PeriodAnalyticsSummary['monthlyBreakdown'];

  if (daysInPeriod > 1 && daysInPeriod <= 31 && hasData) {
    const dayMap = new Map<
      string,
      { date: string; salesRevenue: number; ordersCount: number; expenses: number; collectionsReceived: number }
    >();
    const ensure = (dk: string) => {
      let row = dayMap.get(dk);
      if (!row) {
        row = { date: dk, salesRevenue: 0, ordersCount: 0, expenses: 0, collectionsReceived: 0 };
        dayMap.set(dk, row);
      }
      return row;
    };
    for (const b of bills) {
      const row = ensure(getIstDateKeyFromMs(b.createdAtMs));
      row.salesRevenue = roundMoney(row.salesRevenue + (b.grandTotal || 0));
      row.ordersCount += 1;
    }
    for (const ex of expenses) {
      const row = ensure(getIstDateKeyFromMs(ex.createdAtMs));
      row.expenses = roundMoney(row.expenses + (ex.amount || 0));
    }
    for (const p of receivedPayments) {
      const row = ensure(getIstDateKeyFromMs(p.createdAtMs));
      row.collectionsReceived = roundMoney(row.collectionsReceived + (p.amount || 0));
    }
    dailyBreakdown = Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  } else if (daysInPeriod > 31 && hasData) {
    const monthMap = new Map<
      string,
      { month: string; salesRevenue: number; ordersCount: number; expenses: number; collectionsReceived: number }
    >();
    const ensure = (mk: string) => {
      let row = monthMap.get(mk);
      if (!row) {
        row = { month: mk, salesRevenue: 0, ordersCount: 0, expenses: 0, collectionsReceived: 0 };
        monthMap.set(mk, row);
      }
      return row;
    };
    for (const b of bills) {
      const row = ensure(getIstDateKeyFromMs(b.createdAtMs).slice(0, 7));
      row.salesRevenue = roundMoney(row.salesRevenue + (b.grandTotal || 0));
      row.ordersCount += 1;
    }
    for (const ex of expenses) {
      const row = ensure(getIstDateKeyFromMs(ex.createdAtMs).slice(0, 7));
      row.expenses = roundMoney(row.expenses + (ex.amount || 0));
    }
    for (const p of receivedPayments) {
      const row = ensure(getIstDateKeyFromMs(p.createdAtMs).slice(0, 7));
      row.collectionsReceived = roundMoney(row.collectionsReceived + (p.amount || 0));
    }
    monthlyBreakdown = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));
  }

  return {
    label: period.label,
    startDate: period.startDate,
    endDate: period.endDate,
    daysInPeriod,
    timezone: IST_TIME_ZONE,
    hasData,
    truncated: Boolean(data.truncated),
    salesRevenue,
    subtotal,
    discounts,
    taxCollected,
    netSalesExTax,
    ordersCount: bills.length,
    billsCount: bills.length,
    averageOrderValue,
    paidOnBills,
    unpaidFromBills,
    paymentStatusBreakdown,
    collectionsReceived,
    receivedTransactionCount: receivedPayments.length,
    outgoingPaid,
    outgoingTransactionCount: outgoingPayments.length,
    paymentMethodBreakdown,
    purchasesTotal,
    purchasesCount: purchases.length,
    totalExpenses,
    expensesCount: expenses.length,
    expenseCategories: Array.from(expenseCatMap.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10),
    totalTransactions: bills.length + payments.length + expenses.length + purchases.length,
    costOfGoodsSold,
    grossProfit,
    netProfit,
    profitDataComplete,
    missingCostItemCount,
    ...(profitNote ? { profitNote } : {}),
    topProducts,
    ...(dailyBreakdown ? { dailyBreakdown } : {}),
    ...(monthlyBreakdown ? { monthlyBreakdown } : {}),
  };
}

export function buildComparisonAnalytics(
  periodA: PeriodAnalyticsSummary,
  periodB: PeriodAnalyticsSummary
): ComparisonAnalyticsPayload {
  return {
    reportType: 'comparison',
    timezone: IST_TIME_ZONE,
    periodA,
    periodB,
    delta: {
      salesRevenue: calcDelta(periodA.salesRevenue, periodB.salesRevenue),
      ordersCount: calcDelta(periodA.ordersCount, periodB.ordersCount),
      averageOrderValue: calcDelta(periodA.averageOrderValue, periodB.averageOrderValue),
      grossProfit: calcDelta(periodA.grossProfit, periodB.grossProfit),
      netProfit: calcDelta(periodA.netProfit, periodB.netProfit),
      totalExpenses: calcDelta(periodA.totalExpenses, periodB.totalExpenses),
      collectionsReceived: calcDelta(periodA.collectionsReceived, periodB.collectionsReceived),
      unpaidFromBills: calcDelta(periodA.unpaidFromBills, periodB.unpaidFromBills),
    },
  };
}
