import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Plus, Printer, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  createExpense,
  deleteExpense,
  fetchAllShopCollections,
} from '../services/shopDataService';
import {
  Bill,
  BillItem,
  Customer,
  Expense,
  Payment,
  Product,
  Purchase,
  Supplier,
} from '../types/models';
import {
  DateFilterKey,
  downloadCsv,
  formatDateTime,
  formatINR,
  getDateRangeBounds,
  roundMoney,
  todayInputDate,
} from '../utils/format';

type ReportTab =
  | 'overview'
  | 'products'
  | 'purchases'
  | 'payments'
  | 'udhaar'
  | 'stock'
  | 'customers'
  | 'suppliers'
  | 'expenses';

export const ReportsPage: React.FC = () => {
  const { shop, firebaseUser, dataVersion, bumpDataVersion } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<ReportTab>('overview');
  const [filter, setFilter] = useState<DateFilterKey>('thisMonth');
  const [customStart, setCustomStart] = useState(() => todayInputDate());
  const [customEnd, setCustomEnd] = useState(() => todayInputDate());
  const [loading, setLoading] = useState(true);

  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [billItems, setBillItems] = useState<BillItem[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);

  // Expense form
  const [expTitle, setExpTitle] = useState('');
  const [expCat, setExpCat] = useState('Shop Rent');
  const [expAmount, setExpAmount] = useState(0);
  const [expNotes, setExpNotes] = useState('');
  const [savingExp, setSavingExp] = useState(false);

  const loadAll = useCallback(async () => {
    if (!shop || !firebaseUser) return;
    setLoading(true);
    try {
      const data = await fetchAllShopCollections(shop.id, firebaseUser.uid);
      setProducts(data.products.filter((p) => !p.isArchived));
      setCustomers(data.customers.filter((c) => !c.isArchived));
      setSuppliers(data.suppliers.filter((s) => !s.isArchived));
      setBills(data.bills);
      setBillItems(data.billItems);
      setPayments(data.payments);
      setPurchases(data.purchases);
      setExpenses(data.expenses);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load reports.', 'error');
    } finally {
      setLoading(false);
    }
  }, [shop, firebaseUser, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll, dataVersion]);

  const report = useMemo(() => {
    const { startMs, endMs } = getDateRangeBounds(filter, customStart, customEnd);
    const fBills = bills.filter((b) => b.createdAtMs >= startMs && b.createdAtMs <= endMs);
    const fItems = billItems.filter((it) => it.createdAtMs >= startMs && it.createdAtMs <= endMs);
    const fPayments = payments.filter((p) => p.createdAtMs >= startMs && p.createdAtMs <= endMs);
    const fPurchases = purchases.filter((po) => po.createdAtMs >= startMs && po.createdAtMs <= endMs);
    const fExpenses = expenses.filter((ex) => ex.createdAtMs >= startMs && ex.createdAtMs <= endMs);

    const salesRevenue = roundMoney(fBills.reduce((s, b) => s + b.grandTotal, 0));
    const billDiscounts = roundMoney(fBills.reduce((s, b) => s + (b.discountAmount || 0), 0));
    const cashCollected = roundMoney(
      fPayments.filter((p) => p.direction === 'received').reduce((s, p) => s + p.amount, 0)
    );
    const outgoingPaid = roundMoney(
      fPayments.filter((p) => p.direction === 'outgoing').reduce((s, p) => s + p.amount, 0)
    );
    const outstandingGenerated = roundMoney(fBills.reduce((s, b) => s + b.remainingBalance, 0));
    const totalPurchases = roundMoney(fPurchases.reduce((s, po) => s + po.totalAmount, 0));
    const totalExpenses = roundMoney(fExpenses.reduce((s, ex) => s + ex.amount, 0));

    // Real Gross Profit from actual item selling vs purchase price snapshots, minus discounts
    const grossRevenueExTax = roundMoney(fItems.reduce((s, it) => s + it.lineTotal, 0));
    const cogs = roundMoney(
      fItems.reduce((s, it) => s + it.quantity * (it.purchasePriceSnapshot || 0), 0)
    );
    const estimatedGrossProfit = roundMoney(grossRevenueExTax - cogs - billDiscounts);
    const estimatedNetProfit = roundMoney(estimatedGrossProfit - totalExpenses);

    // Product-wise breakdown
    const prodMap = new Map<string, { name: string; qty: number; revenue: number; cost: number; profit: number }>();
    for (const it of fItems) {
      const cur = prodMap.get(it.productId) || {
        name: it.productName,
        qty: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      };
      const cost = roundMoney(it.quantity * (it.purchasePriceSnapshot || 0));
      cur.qty += it.quantity;
      cur.revenue = roundMoney(cur.revenue + it.lineTotal);
      cur.cost = roundMoney(cur.cost + cost);
      cur.profit = roundMoney(cur.revenue - cur.cost);
      prodMap.set(it.productId, cur);
    }

    const lowStock = products.filter((p) => p.stockQty <= p.minStockAlert);
    const pendingUdhaarBills = bills.filter((b) => b.remainingBalance > 0);

    const billIdsWithItems = new Set(fItems.map((it) => it.billId));
    const billsMissingItems = fBills.filter((b) => !billIdsWithItems.has(b.id)).length;

    return {
      fBills,
      fPayments,
      fPurchases,
      fExpenses,
      salesRevenue,
      billDiscounts,
      cashCollected,
      outgoingPaid,
      outstandingGenerated,
      totalPurchases,
      totalExpenses,
      cogs,
      estimatedGrossProfit,
      estimatedNetProfit,
      billsMissingItems,
      productRows: Array.from(prodMap.values()).sort((a, b) => b.revenue - a.revenue),
      lowStock,
      pendingUdhaarBills,
    };
  }, [bills, billItems, payments, purchases, expenses, products, filter, customStart, customEnd]);

  const handleExportCsv = () => {
    if (tab === 'products') {
      downloadCsv(
        'product-sales-report.csv',
        ['Product', 'Qty Sold', 'Sales Revenue', 'Cost', 'Estimated Profit'],
        report.productRows.map((r) => [r.name, r.qty, r.revenue, r.cost, r.profit])
      );
    } else if (tab === 'udhaar') {
      downloadCsv(
        'udhaar-report.csv',
        ['Bill #', 'Customer', 'Total', 'Paid', 'Outstanding', 'Status'],
        report.pendingUdhaarBills.map((b) => [b.billNumber, b.customerName, b.grandTotal, b.amountPaid, b.remainingBalance, b.paymentStatus])
      );
    } else if (tab === 'stock') {
      downloadCsv(
        'stock-report.csv',
        ['Product', 'Category', 'Stock Qty', 'Min Alert', 'Unit', 'Purchase Price', 'Selling Price'],
        products.map((p) => [p.name, p.categoryName || 'General', p.stockQty, p.minStockAlert, p.unit, p.purchasePrice, p.sellingPrice])
      );
    } else if (tab === 'payments') {
      downloadCsv(
        'payments-report.csv',
        ['Party', 'Direction', 'Method', 'Amount', 'Reference', 'Date'],
        report.fPayments.map((p) => [p.partyName, p.direction, p.method, p.amount, p.transactionRef || '', formatDateTime(p.createdAtMs)])
      );
    } else if (tab === 'purchases') {
      downloadCsv(
        'purchases-report.csv',
        ['PO #', 'Supplier', 'Total', 'Paid', 'Remaining', 'Status', 'Date'],
        report.fPurchases.map((p) => [p.purchaseNumber, p.supplierName, p.totalAmount, p.amountPaid, p.remainingBalance, p.paymentStatus, formatDateTime(p.createdAtMs)])
      );
    } else {
      downloadCsv(
        'sales-report.csv',
        ['Bill #', 'Customer', 'Grand Total', 'Paid', 'Outstanding', 'Status', 'Date'],
        report.fBills.map((b) => [b.billNumber, b.customerName, b.grandTotal, b.amountPaid, b.remainingBalance, b.paymentStatus, formatDateTime(b.createdAtMs)])
      );
    }
    showToast('Report CSV downloaded.');
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !firebaseUser) return;
    setSavingExp(true);
    try {
      await createExpense(shop.id, firebaseUser.uid, {
        title: expTitle,
        category: expCat,
        amount: expAmount,
        notes: expNotes,
      });
      setExpTitle('');
      setExpAmount(0);
      setExpNotes('');
      bumpDataVersion();
      await loadAll();
      showToast('Expense recorded.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add expense.', 'error');
    } finally {
      setSavingExp(false);
    }
  };

  const currency = shop?.currencySymbol || '₹';

  return (
    <div className="space-y-5">
      {/* Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl overflow-x-auto max-w-full">
          {(
            [
              ['today', 'Daily'],
              ['last7', 'Weekly'],
              ['thisMonth', 'Monthly'],
              ['thisYear', 'Yearly'],
              ['custom', 'Custom'],
            ] as Array<[DateFilterKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                filter === key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[40px] px-3.5 rounded-xl btn-royal-gold text-xs flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" /> Print / PDF
          </button>
        </div>
      </div>

      {filter === 'custom' && (
        <div className="flex flex-wrap items-center gap-3 dm-card rounded-2xl p-3 no-print">
          <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
          <span className="text-xs text-slate-500">to</span>
          <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
        </div>
      )}

      {/* Report Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl overflow-x-auto max-w-full no-print">
        {(
          [
            ['overview', 'Sales & Profit'],
            ['products', 'Product Sales'],
            ['purchases', 'Purchases'],
            ['payments', 'Collections'],
            ['udhaar', 'Udhaar'],
            ['stock', 'Stock & Low'],
            ['customers', 'Customers'],
            ['suppliers', 'Suppliers'],
            ['expenses', 'Expenses'],
          ] as Array<[ReportTab, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
              tab === k
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#9a7412] dark:text-[#d4af37]" /></div>
      ) : (
        <>
          {tab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="dm-card rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Sales revenue (billed)</p>
                  <p className="font-mono-num font-bold text-xl mt-1">{formatINR(report.salesRevenue, currency)}</p>
                </div>
                <div className="dm-card rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Cash collected</p>
                  <p className="font-mono-num font-bold text-xl text-emerald-700 dark:text-emerald-400 mt-1">
                    {formatINR(report.cashCollected, currency)}
                  </p>
                </div>
                <div className="dm-card rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Outstanding (period bills)</p>
                  <p className="font-mono-num font-bold text-xl text-amber-700 dark:text-amber-400 mt-1">
                    {formatINR(report.outstandingGenerated, currency)}
                  </p>
                </div>
                <div className="dm-card rounded-2xl p-4">
                  <p className="text-xs text-slate-500">Estimated gross profit</p>
                  <p
                    className={`font-mono-num font-bold text-xl mt-1 ${
                      report.estimatedGrossProfit >= 0
                        ? 'text-[#8c6910] dark:text-[#f2dda0]'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {formatINR(report.estimatedGrossProfit, currency)}
                  </p>
                </div>
              </div>

              <section className="dm-card rounded-2xl p-5 space-y-2 text-sm">
                <h2 className="font-display font-bold text-base mb-2">Profit breakdown</h2>
                <div className="flex justify-between">
                  <span className="text-slate-500">Cost of goods sold (from purchase price snapshots)</span>
                  <span className="font-mono-num">{formatINR(report.cogs, currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Bill-level discounts</span>
                  <span className="font-mono-num">-{formatINR(report.billDiscounts, currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Recorded shop expenses</span>
                  <span className="font-mono-num">-{formatINR(report.totalExpenses, currency)}</span>
                </div>
                <div className="flex justify-between font-bold text-base pt-2 border-t border-slate-200 dark:border-slate-700">
                  <span>Estimated net profit</span>
                  <span className="font-mono-num">{formatINR(report.estimatedNetProfit, currency)}</span>
                </div>
                <p className="text-xs text-slate-500 pt-1">
                  Sales revenue is never counted as profit. Profit is estimated strictly from item selling totals minus purchase price snapshots, discounts, and recorded expenses.
                </p>
                {report.billsMissingItems > 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Note: {report.billsMissingItems} of {report.fBills.length} bill(s) in this period are missing item-level cost records, so profit may be incomplete.
                  </p>
                )}
              </section>
            </div>
          )}

          {tab === 'products' && (
            <ReportTable
              empty="No product sales in this date range."
              headers={['Product', 'Qty sold', 'Revenue', 'Cost', 'Est. profit']}
              rows={report.productRows.map((r) => [
                r.name,
                r.qty,
                formatINR(r.revenue, currency),
                formatINR(r.cost, currency),
                formatINR(r.profit, currency),
              ])}
            />
          )}

          {tab === 'purchases' && (
            <ReportTable
              empty="No supplier purchases in this date range."
              headers={['PO #', 'Supplier', 'Total', 'Paid', 'Remaining', 'Date']}
              rows={report.fPurchases.map((p) => [
                p.purchaseNumber,
                p.supplierName,
                formatINR(p.totalAmount, currency),
                formatINR(p.amountPaid, currency),
                formatINR(p.remainingBalance, currency),
                formatDateTime(p.createdAtMs),
              ])}
            />
          )}

          {tab === 'payments' && (
            <ReportTable
              empty="No payment transactions in this date range."
              headers={['Party', 'Type', 'Method', 'Amount', 'Date']}
              rows={report.fPayments.map((p) => [
                p.partyName,
                p.direction,
                p.method.replace('_', ' '),
                `${p.direction === 'received' ? '+' : '-'}${formatINR(p.amount, currency)}`,
                formatDateTime(p.createdAtMs),
              ])}
            />
          )}

          {tab === 'udhaar' && (
            <ReportTable
              empty="No pending udhaar bills."
              headers={['Bill #', 'Customer', 'Total', 'Paid', 'Pending', 'Status']}
              rows={report.pendingUdhaarBills.map((b) => [
                b.billNumber,
                b.customerName,
                formatINR(b.grandTotal, currency),
                formatINR(b.amountPaid, currency),
                formatINR(b.remainingBalance, currency),
                b.paymentStatus,
              ])}
            />
          )}

          {tab === 'stock' && (
            <ReportTable
              empty="No products in stock yet."
              headers={['Product', 'Category', 'Available', 'Min alert', 'Status']}
              rows={products.map((p) => [
                p.name,
                p.categoryName || 'General',
                `${p.stockQty} ${p.unit}`,
                `${p.minStockAlert} ${p.unit}`,
                p.stockQty <= p.minStockAlert ? 'Low Stock' : 'OK',
              ])}
            />
          )}

          {tab === 'customers' && (
            <ReportTable
              empty="No customers yet."
              headers={['Customer', 'Phone', 'Purchases', 'Paid', 'Udhaar']}
              rows={customers.map((c) => [
                c.name,
                c.phone,
                formatINR(c.totalPurchases, currency),
                formatINR(c.totalPayments, currency),
                formatINR(c.outstandingUdhaar, currency),
              ])}
            />
          )}

          {tab === 'suppliers' && (
            <ReportTable
              empty="No suppliers yet."
              headers={['Supplier', 'Phone', 'Purchases', 'Paid', 'Payable']}
              rows={suppliers.map((s) => [
                s.name,
                s.phone,
                formatINR(s.totalPurchases, currency),
                formatINR(s.totalPaid, currency),
                formatINR(s.remainingBalance, currency),
              ])}
            />
          )}

          {tab === 'expenses' && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddExpense}
                className="dm-card rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 no-print"
              >
                <input type="text" required value={expTitle} onChange={(e) => setExpTitle(e.target.value)} placeholder="Expense title (e.g. Electricity)" className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
                <input type="text" value={expCat} onChange={(e) => setExpCat(e.target.value)} placeholder="Category" className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
                <input type="number" min="0.01" step="0.01" required value={expAmount || ''} onChange={(e) => setExpAmount(Number(e.target.value))} placeholder="Amount (₹)" className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
                <button type="submit" disabled={savingExp} className="min-h-[44px] px-4 rounded-xl btn-royal-gold text-sm flex items-center justify-center gap-1.5">
                  <Plus className="w-4 h-4" /> Add Expense
                </button>
              </form>

              <section className="dm-card rounded-2xl p-4">
                {report.fExpenses.length === 0 ? (
                  <p className="text-sm text-slate-500 text-center py-8">No expenses recorded in this period.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.fExpenses.map((ex) => (
                      <div key={ex.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                        <div>
                          <p className="font-medium">{ex.title} · <span className="text-xs text-slate-500">{ex.category}</span></p>
                          <p className="text-xs text-slate-500">{formatDateTime(ex.createdAtMs)}</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono-num font-bold text-red-700 dark:text-red-400">
                            {formatINR(ex.amount, currency)}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await deleteExpense(ex.id);
                                bumpDataVersion();
                                await loadAll();
                                showToast('Expense deleted.');
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : 'Failed to delete expense.', 'error');
                              }
                            }}
                            aria-label="Delete expense"
                            className="p-2 text-slate-400 hover:text-red-600 no-print"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
};

const ReportTable: React.FC<{
  headers: string[];
  rows: Array<Array<string | number>>;
  empty: string;
}> = ({ headers, rows, empty }) => (
  <section className="dm-card rounded-2xl overflow-hidden">
    {rows.length === 0 ? (
      <p className="text-sm text-slate-500 text-center py-10">{empty}</p>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
            <tr>
              {headers.map((h) => (
                <th key={h} className="px-4 py-3 font-semibold whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((cell, j) => (
                  <td key={j} className={`px-4 py-3 whitespace-nowrap ${j > 0 ? 'font-mono-num' : 'font-medium'}`}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
);
