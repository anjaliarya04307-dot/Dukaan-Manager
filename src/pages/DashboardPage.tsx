import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Plus,
  RefreshCw,
  Loader2,
  ArrowRight,
  Mic,
  Crown,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import {
  fetchBillItems,
  fetchBills,
  fetchCustomers,
  fetchExpenses,
  fetchPayments,
  fetchProducts,
} from '../services/shopDataService';
import { Bill, BillItem, Customer, Expense, NavSection, Payment, Product } from '../types/models';
import {
  DateFilterKey,
  formatDateTime,
  formatINR,
  getDateRangeBounds,
  roundMoney,
  todayInputDate,
} from '../utils/format';

interface DashboardPageProps {
  onNavigate: (section: NavSection) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onNavigate }) => {
  const { shop, firebaseUser, dataVersion } = useAuth();
  const { theme, planTier } = useTheme();
  const { showToast } = useToast();
  const isPremium = planTier === 'premium';

  const [filter, setFilter] = useState<DateFilterKey>('today');
  const [customStart, setCustomStart] = useState(() => todayInputDate());
  const [customEnd, setCustomEnd] = useState(() => todayInputDate());
  const [loading, setLoading] = useState(true);

  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [billItems, setBillItems] = useState<BillItem[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);

  const [hasLoaded, setHasLoaded] = useState(false);

  const loadData = useCallback(async () => {
    if (!shop || !firebaseUser) return;
    setLoading(true);
    try {
      const [prods, custs, billList, itemList, paymentList, expenseList] = await Promise.all([
        fetchProducts(shop.id, firebaseUser.uid),
        fetchCustomers(shop.id, firebaseUser.uid),
        fetchBills(shop.id, firebaseUser.uid),
        fetchBillItems(shop.id, firebaseUser.uid),
        fetchPayments(shop.id, firebaseUser.uid),
        fetchExpenses(shop.id, firebaseUser.uid),
      ]);
      setProducts(prods.filter((p) => !p.isArchived));
      setCustomers(custs.filter((c) => !c.isArchived));
      setBills(billList);
      setBillItems(itemList);
      setPayments(paymentList);
      setExpenses(expenseList);
      setHasLoaded(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load dashboard.', 'error');
    } finally {
      setLoading(false);
    }
  }, [shop, firebaseUser, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData, dataVersion]);

  const metrics = useMemo(() => {
    const { startMs, endMs } = getDateRangeBounds(filter, customStart, customEnd);
    const { startMs: todayStart, endMs: todayEnd } = getDateRangeBounds('today');
    const { startMs: monthStart } = getDateRangeBounds('thisMonth');

    const filteredBills = bills.filter((b) => b.createdAtMs >= startMs && b.createdAtMs <= endMs);
    const filteredReceived = payments.filter(
      (p) => p.direction === 'received' && p.createdAtMs >= startMs && p.createdAtMs <= endMs
    );
    const filteredExpenses = expenses.filter((e) => e.createdAtMs >= startMs && e.createdAtMs <= endMs);

    const todayBills = bills.filter((b) => b.createdAtMs >= todayStart && b.createdAtMs <= todayEnd);
    const todayReceived = payments.filter(
      (p) => p.direction === 'received' && p.createdAtMs >= todayStart && p.createdAtMs <= todayEnd
    );
    const todayExpenses = expenses.filter((e) => e.createdAtMs >= todayStart && e.createdAtMs <= todayEnd);

    const lowStockProducts = products.filter((p) => p.stockQty <= p.minStockAlert);
    const totalPendingUdhaar = roundMoney(
      bills.reduce((sum, b) => sum + Math.max(0, b.remainingBalance || 0), 0)
    );

    const prodAgg = new Map<string, { id: string; name: string; qty: number; revenue: number }>();
    for (const item of billItems) {
      if (item.createdAtMs < startMs || item.createdAtMs > endMs) continue;
      const cur = prodAgg.get(item.productId) || {
        id: item.productId,
        name: item.productName,
        qty: 0,
        revenue: 0,
      };
      cur.qty += item.quantity;
      cur.revenue = roundMoney(cur.revenue + item.lineTotal);
      prodAgg.set(item.productId, cur);
    }
    const bestSellers = Array.from(prodAgg.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    const dayMap = new Map<string, number>();
    const monthBillsAsc = bills
      .filter((b) => b.createdAtMs >= monthStart && b.createdAtMs <= todayEnd)
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
    for (const b of monthBillsAsc) {
      const label = new Date(b.createdAtMs).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
      });
      dayMap.set(label, roundMoney((dayMap.get(label) || 0) + b.grandTotal));
    }
    const monthlyChart = Array.from(dayMap.entries()).map(([date, sales]) => ({ date, sales }));

    return {
      periodSales: roundMoney(filteredBills.reduce((s, b) => s + b.grandTotal, 0)),
      periodCollection: roundMoney(filteredReceived.reduce((s, p) => s + p.amount, 0)),
      periodOutstanding: roundMoney(filteredBills.reduce((s, b) => s + b.remainingBalance, 0)),
      periodExpenses: roundMoney(filteredExpenses.reduce((s, e) => s + e.amount, 0)),
      todaySales: roundMoney(todayBills.reduce((s, b) => s + b.grandTotal, 0)),
      todayCollection: roundMoney(todayReceived.reduce((s, p) => s + p.amount, 0)),
      todayOutstanding: roundMoney(todayBills.reduce((s, b) => s + b.remainingBalance, 0)),
      todayExpenses: roundMoney(todayExpenses.reduce((s, e) => s + e.amount, 0)),
      totalPendingUdhaar,
      lowStockProducts,
      totalCustomers: customers.length,
      totalProducts: products.length,
      totalBills: bills.length,
      recentBills: filteredBills.slice(0, 5),
      recentTransactions: payments.slice(0, 5),
      bestSellers,
      monthlyChart,
    };
  }, [bills, billItems, payments, expenses, products, customers, filter, customStart, customEnd]);

  const currency = shop?.currencySymbol || '₹';

  return (
    <div className="space-y-6">
      {/* Executive Welcome & BETU AI Command Strip */}
      <section
        className={`rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
          isPremium ? 'dm-card-premium' : 'dm-card'
        }`}
      >
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-[#5a5e6b] dark:text-[#a6aab5]">
            <span className="truncate font-medium text-[#9a7412] dark:text-[#e8c96b]">
              {shop?.shopName || 'Dukaan Manager'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{isPremium ? 'Premium' : 'Standard'}</span>
            {isPremium && <Crown className="w-3.5 h-3.5 text-[#9a7412] dark:text-[#e8c96b] shrink-0" />}
          </div>
          <h2 className="font-display font-bold text-xl sm:text-2xl tracking-tight text-[#14151a] dark:text-[#f5f6f8]">
            Manage Smarter, Grow Faster.
          </h2>
          <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5]">
            One Platform. Complete Business Control. · Powered by BETU AI
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="min-h-[44px] px-4 rounded-xl border border-[#9a7412]/35 dark:border-[#d4af37]/40 bg-[#9a7412]/8 dark:bg-[#d4af37]/10 hover:bg-[#9a7412]/14 dark:hover:bg-[#d4af37]/18 text-[#7c5b0b] dark:text-[#f2dda0] text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            <Mic className="w-4 h-4 shrink-0" />
            <span>Ask BETU AI</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('billing')}
            className="min-h-[44px] px-4 rounded-xl btn-royal-gold text-sm flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>New Bill</span>
          </button>
        </div>
      </section>

      {/* Date Filter & Refresh Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-black/[0.04] dark:bg-[#101218] border dm-hairline rounded-xl overflow-x-auto max-w-full">
          {(
            [
              ['today', 'Today'],
              ['yesterday', 'Yesterday'],
              ['last7', '7 Days'],
              ['last30', '30 Days'],
              ['thisMonth', 'This Month'],
              ['custom', 'Custom'],
            ] as Array<[DateFilterKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                filter === key
                  ? isPremium
                    ? 'bg-gradient-to-r from-[#d4af37] to-[#b68c1d] text-[#090a0d]'
                    : 'bg-white dark:bg-[#1c202c] text-[#9a7412] dark:text-[#f2dda0] border border-[#9a7412]/25 dark:border-[#d4af37]/30'
                  : 'text-[#5a5e6b] dark:text-[#9ca3af] hover:text-[#14151a] dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          aria-label="Refresh dashboard"
          className="self-start sm:self-auto min-h-[40px] px-3.5 rounded-xl border dm-hairline bg-white dark:bg-[#101218] text-xs font-semibold text-[#14151a] dark:text-[#e5e7eb] hover:border-[#d4af37]/45 flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {filter === 'custom' && (
        <div className="flex flex-wrap items-center gap-3 dm-card rounded-2xl p-3">
          <input
            type="date"
            value={customStart}
            onChange={(e) => setCustomStart(e.target.value)}
            aria-label="Start date"
            className="min-h-[40px] px-3 rounded-lg border dm-hairline bg-transparent text-sm font-mono-num"
          />
          <span className="text-xs text-[#5a5e6b] dark:text-[#a6aab5]">to</span>
          <input
            type="date"
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
            aria-label="End date"
            className="min-h-[40px] px-3 rounded-lg border dm-hairline bg-transparent text-sm font-mono-num"
          />
        </div>
      )}

      {loading && !hasLoaded ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#9a7412] dark:text-[#d4af37]" />
        </div>
      ) : (
        <>
          {/* Primary Financial KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <MetricTile
              label={filter === 'today' ? "Today's total sales" : 'Period sales'}
              value={formatINR(metrics.periodSales, currency)}
              sub={`Today ${formatINR(metrics.todaySales, currency)}`}
              tone="gold"
              premium={isPremium}
            />
            <MetricTile
              label={filter === 'today' ? "Today's collection" : 'Period collection'}
              value={formatINR(metrics.periodCollection, currency)}
              sub={`Today ${formatINR(metrics.todayCollection, currency)}`}
              tone="emerald"
              premium={isPremium}
            />
            <MetricTile
              label={filter === 'today' ? "Today's expenses" : 'Period expenses'}
              value={formatINR(metrics.periodExpenses, currency)}
              sub={`Today ${formatINR(metrics.todayExpenses, currency)}`}
              tone="silver"
              premium={isPremium}
              onClick={() => onNavigate('reports')}
            />
            <MetricTile
              label="Total pending udhaar"
              value={formatINR(metrics.totalPendingUdhaar, currency)}
              sub="View ledger"
              tone={metrics.totalPendingUdhaar > 0 ? 'amber' : 'default'}
              premium={isPremium}
              onClick={() => onNavigate('udhaar')}
            />
          </div>

          {/* Secondary Operational Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <MetricTile
              label="Total customers"
              value={String(metrics.totalCustomers)}
              premium={isPremium}
              onClick={() => onNavigate('customers')}
            />
            <MetricTile
              label="Total products"
              value={String(metrics.totalProducts)}
              premium={isPremium}
              onClick={() => onNavigate('products')}
            />
            <MetricTile
              label="Low-stock products"
              value={String(metrics.lowStockProducts.length)}
              tone={metrics.lowStockProducts.length > 0 ? 'amber' : 'default'}
              premium={isPremium}
              onClick={() => onNavigate('inventory')}
            />
            <MetricTile
              label="Total bills generated"
              value={String(metrics.totalBills)}
              premium={isPremium}
              onClick={() => onNavigate('billing')}
            />
          </div>

          {/* Monthly Sales Overview Chart */}
          <section className={`${isPremium ? 'dm-card-premium' : 'dm-card'} rounded-2xl p-4 sm:p-5 space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-base">Monthly sales overview</h2>
                <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5]">
                  Actual billed revenue for the current month
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs font-semibold text-[#9a7412] dark:text-[#e8c96b] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                Full reports <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {metrics.monthlyChart.length === 0 ? (
              <p className="text-sm text-[#5a5e6b] dark:text-[#a6aab5] py-10 text-center">
                Create your first bill this month to see daily sales trends.
              </p>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.monthlyChart} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={theme === 'dark' ? 'rgba(212,175,55,0.12)' : 'rgba(154,116,18,0.14)'}
                    />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: theme === 'dark' ? '#9ca3af' : '#5a5e6b' }}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: theme === 'dark' ? '#9ca3af' : '#5a5e6b' }}
                    />
                    <Tooltip
                      formatter={(val: unknown) => formatINR(Number(val) || 0, currency)}
                      contentStyle={{
                        borderRadius: '12px',
                        border: theme === 'dark' ? '1px solid rgba(212,175,55,0.4)' : '1px solid rgba(154,116,18,0.35)',
                        backgroundColor: theme === 'dark' ? '#101218' : '#ffffff',
                        color: theme === 'dark' ? '#f5f6f8' : '#14151a',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="sales"
                      fill={theme === 'dark' ? (isPremium ? '#e8c96b' : '#d4af37') : '#b38719'}
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Lists Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Recent Bills */}
            <section className="dm-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display font-bold text-sm">Recent bills</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('billing')}
                  className="text-xs font-semibold text-[#9a7412] dark:text-[#e8c96b] hover:underline"
                >
                  Open billing
                </button>
              </div>
              {metrics.recentBills.length === 0 ? (
                <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5] py-8 text-center">
                  No bills in this date range.
                </p>
              ) : (
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07]">
                  {metrics.recentBills.map((b) => (
                    <div key={b.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium truncate">
                          {b.customerName} · <span className="font-mono-num text-[#9a7412] dark:text-[#e8c96b]">#{b.billNumber}</span>
                        </p>
                        <p className="text-xs text-[#5a5e6b] dark:text-[#9ca3af]">{formatDateTime(b.createdAtMs)}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono-num font-semibold">{formatINR(b.grandTotal, currency)}</p>
                        <p className="text-xs text-[#5a5e6b] dark:text-[#9ca3af] capitalize">{b.paymentStatus}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Recent Transactions */}
            <section className="dm-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display font-bold text-sm">Recent transactions</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('payments')}
                  className="text-xs font-semibold text-[#9a7412] dark:text-[#e8c96b] hover:underline"
                >
                  All payments
                </button>
              </div>
              {metrics.recentTransactions.length === 0 ? (
                <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5] py-8 text-center">
                  No payment transactions yet.
                </p>
              ) : (
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07]">
                  {metrics.recentTransactions.map((p) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{p.partyName}</p>
                        <p className="text-xs text-[#5a5e6b] dark:text-[#9ca3af]">
                          {p.method.replace('_', ' ')} · {formatDateTime(p.createdAtMs)}
                        </p>
                      </div>
                      <span
                        className={`font-mono-num font-semibold shrink-0 ${
                          p.direction === 'received'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {p.direction === 'received' ? '+' : '-'}
                        {formatINR(p.amount, currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Best-Selling Products */}
            <section className="dm-card rounded-2xl p-4 sm:p-5">
              <h2 className="font-display font-bold text-sm mb-3">Best-selling products</h2>
              {metrics.bestSellers.length === 0 ? (
                <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5] py-8 text-center">
                  No product sales in this period.
                </p>
              ) : (
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07]">
                  {metrics.bestSellers.map((item) => (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <span className="font-medium truncate">{item.name}</span>
                      <span className="text-xs font-mono-num text-[#5a5e6b] dark:text-[#c9cdd4] shrink-0">
                        {item.qty} sold · {formatINR(item.revenue, currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Low-Stock Alert Watchlist */}
            <section className="dm-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display font-bold text-sm flex items-center gap-1.5">
                  {metrics.lowStockProducts.length > 0 && (
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  Low-stock products
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="text-xs font-semibold text-[#9a7412] dark:text-[#e8c96b] hover:underline"
                >
                  Restock
                </button>
              </div>
              {metrics.lowStockProducts.length === 0 ? (
                <p className="text-xs text-[#5a5e6b] dark:text-[#a6aab5] py-8 text-center">
                  All products are above minimum stock levels.
                </p>
              ) : (
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.07]">
                  {metrics.lowStockProducts.slice(0, 5).map((p) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <span className="font-medium truncate">{p.name}</span>
                      <span className="text-xs font-mono-num font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                        {p.stockQty} / {p.minStockAlert} {p.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};

interface MetricTileProps {
  label: string;
  value: string;
  sub?: string;
  tone?: 'default' | 'gold' | 'emerald' | 'amber' | 'silver';
  premium?: boolean;
  onClick?: () => void;
}

const MetricTile: React.FC<MetricTileProps> = ({
  label,
  value,
  sub,
  tone = 'default',
  premium = false,
  onClick,
}) => {
  const valueClass =
    tone === 'gold'
      ? 'text-gold-metallic'
      : tone === 'emerald'
        ? 'text-emerald-700 dark:text-emerald-400'
        : tone === 'amber'
          ? 'text-amber-600 dark:text-amber-400'
          : tone === 'silver'
            ? 'text-[#3f4452] dark:text-[#e5e7eb]'
            : 'text-[#14151a] dark:text-[#f5f6f8]';

  const cardBase = premium && tone === 'gold' ? 'dm-card-premium' : 'dm-card';

  const content = (
    <>
      <p className="text-xs font-medium text-[#5a5e6b] dark:text-[#a6aab5] truncate">{label}</p>
      <p className={`font-mono-num font-bold text-xl sm:text-2xl mt-1.5 truncate ${valueClass}`}>
        {value}
      </p>
      {sub && <p className="text-xs text-[#5a5e6b] dark:text-[#8b909d] mt-1 truncate">{sub}</p>}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`text-left ${cardBase} hover:border-[#d4af37]/55 rounded-2xl p-4 transition-colors min-w-0`}
      >
        {content}
      </button>
    );
  }
  return (
    <div className={`${cardBase} rounded-2xl p-4 min-w-0`}>
      {content}
    </div>
  );
};
