export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatINR(amount: number, symbol = '₹'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = Math.abs(safe).toLocaleString('en-IN', {
    minimumFractionDigits: Math.abs(safe) % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${safe < 0 ? '-' : ''}${symbol}${formatted}`;
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86_400_000;

function getIstParts(ms: number = Date.now()): { year: number; month: number; day: number } {
  const shifted = new Date(ms + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function istDayStartMs(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
}

export function formatDateTime(ms: number): string {
  if (!Number.isFinite(ms)) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function formatDateShort(ms: number): string {
  if (!Number.isFinite(ms)) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms));
}

export function todayInputDate(): string {
  const { year, month, day } = getIstParts();
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

export type DateFilterKey =
  | 'today'
  | 'yesterday'
  | 'last7'
  | 'last30'
  | 'thisMonth'
  | 'thisYear'
  | 'custom';

export function getDateRangeBounds(
  filter: DateFilterKey,
  customStart?: string,
  customEnd?: string
): { startMs: number; endMs: number } {
  const { year, month, day } = getIstParts();
  const startOfToday = istDayStartMs(year, month, day);
  const endOfToday = startOfToday + DAY_MS - 1;

  switch (filter) {
    case 'today':
      return { startMs: startOfToday, endMs: endOfToday };
    case 'yesterday':
      return { startMs: startOfToday - DAY_MS, endMs: startOfToday - 1 };
    case 'last7':
      return { startMs: startOfToday - 6 * DAY_MS, endMs: endOfToday };
    case 'last30':
      return { startMs: startOfToday - 29 * DAY_MS, endMs: endOfToday };
    case 'thisMonth':
      return {
        startMs: istDayStartMs(year, month, 1),
        endMs: endOfToday,
      };
    case 'thisYear':
      return {
        startMs: istDayStartMs(year, 1, 1),
        endMs: endOfToday,
      };
    case 'custom': {
      const parsedStart = customStart ? Date.parse(`${customStart}T00:00:00+05:30`) : NaN;
      const parsedEnd = customEnd ? Date.parse(`${customEnd}T23:59:59.999+05:30`) : NaN;
      const s = Number.isFinite(parsedStart) ? parsedStart : startOfToday;
      const e = Number.isFinite(parsedEnd) ? parsedEnd : endOfToday;
      return { startMs: Math.min(s, e), endMs: Math.max(s, e) };
    }
  }
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const esc = (v: string | number) => {
    const raw = String(v ?? '');
    const neutralized = typeof v === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(neutralized) ? `"${neutralized.replace(/"/g, '""')}"` : neutralized;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
