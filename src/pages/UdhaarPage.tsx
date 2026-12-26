import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  Download,
  IndianRupee,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  fetchBills,
  fetchCustomers,
  recordBillPaymentTransaction,
} from '../services/shopDataService';
import { Bill, Customer, PaymentMethod } from '../types/models';
import { downloadCsv, formatDateTime, formatINR, makeId, roundMoney } from '../utils/format';

export const UdhaarPage: React.FC = () => {
  const { shop, firebaseUser, dataVersion, bumpDataVersion } = useAuth();
  const { showToast } = useToast();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [tab, setTab] = useState<'customers' | 'bills'>('customers');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [payBill, setPayBill] = useState<Bill | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payRef, setPayRef] = useState('');
  const [payReqId, setPayReqId] = useState('');
  const [paying, setPaying] = useState(false);

  const loadAll = useCallback(async () => {
    if (!shop || !firebaseUser) return;
    setLoading(true);
    try {
      const [custs, billList] = await Promise.all([
        fetchCustomers(shop.id, firebaseUser.uid),
        fetchBills(shop.id, firebaseUser.uid),
      ]);
      setCustomers(custs);
      setBills(billList);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load udhaar ledger.', 'error');
    } finally {
      setLoading(false);
    }
  }, [shop, firebaseUser, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll, dataVersion]);

  const pendingBills = useMemo(
    () => bills.filter((b) => b.remainingBalance > 0),
    [bills]
  );

  // Derive customer-wise udhaar strictly from remaining balances on unpaid/partial bills
  const udhaarByCustomer = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .map((c) => {
        const custPending = pendingBills.filter((b) => b.customerId === c.id);
        const computedDue = roundMoney(custPending.reduce((s, b) => s + b.remainingBalance, 0));
        return { customer: c, pendingBills: custPending, due: computedDue };
      })
      .filter((row) => row.due > 0)
      .filter(
        (row) =>
          !q ||
          row.customer.name.toLowerCase().includes(q) ||
          row.customer.phone.includes(q)
      )
      .sort((a, b) => b.due - a.due);
  }, [customers, pendingBills, search]);

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pendingBills.filter(
      (b) =>
        !q ||
        b.customerName.toLowerCase().includes(q) ||
        (b.customerPhone || '').includes(q) ||
        b.billNumber.toLowerCase().includes(q)
    );
  }, [pendingBills, search]);

  const totalOutstanding = useMemo(
    () => roundMoney(pendingBills.reduce((s, b) => s + b.remainingBalance, 0)),
    [pendingBills]
  );
  const partialCount = pendingBills.filter((b) => b.paymentStatus === 'partial').length;
  const unpaidCount = pendingBills.filter((b) => b.paymentStatus === 'unpaid').length;

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !firebaseUser || !payBill || paying) return;
    setPaying(true);
    try {
      await recordBillPaymentTransaction({
        clientRequestId: payReqId,
        shopId: shop.id,
        ownerUid: firebaseUser.uid,
        billId: payBill.id,
        amount: payAmount,
        method: payMethod,
        transactionRef: payRef,
        notes: '',
      });
      showToast(`Collected ${formatINR(payAmount, shop.currencySymbol || '₹')} from ${payBill.customerName}.`);
      setPayBill(null);
      setPayRef('');
      bumpDataVersion();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Payment collection failed.', 'error');
    } finally {
      setPaying(false);
    }
  };

  const handleExport = () => {
    downloadCsv(
      'dukaan-udhaar-report.csv',
      ['Bill #', 'Customer', 'Phone', 'Grand Total', 'Paid', 'Pending Udhaar', 'Status', 'Date'],
      pendingBills.map((b) => [
        b.billNumber,
        b.customerName,
        b.customerPhone || '',
        b.grandTotal,
        b.amountPaid,
        b.remainingBalance,
        b.paymentStatus,
        formatDateTime(b.createdAtMs),
      ])
    );
  };

  const currency = shop?.currencySymbol || '₹';

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="dm-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">Total outstanding udhaar</p>
          <p className="font-mono-num font-bold text-2xl text-red-700 dark:text-red-400 mt-1">
            {formatINR(totalOutstanding, currency)}
          </p>
        </div>
        <div className="dm-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">Partially paid bills</p>
          <p className="font-mono-num font-bold text-2xl text-amber-700 dark:text-amber-400 mt-1">
            {partialCount}
          </p>
        </div>
        <div className="dm-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">Fully unpaid bills</p>
          <p className="font-mono-num font-bold text-2xl mt-1">{unpaidCount}</p>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-col md:flex-row gap-3 justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer name, phone, or bill #..."
            className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setTab('customers')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap ${
                tab === 'customers' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Customer-wise ({udhaarByCustomer.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('bills')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap ${
                tab === 'bills' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Bill-wise ({filteredBills.length})
            </button>
          </div>
          <button
            type="button"
            disabled={pendingBills.length === 0}
            onClick={handleExport}
            className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
        </div>
      </div>

      {/* Lists */}
      {loading ? (
        <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#9a7412] dark:text-[#d4af37]" /></div>
      ) : pendingBills.length === 0 ? (
        <div className="dm-card rounded-2xl p-10 text-center space-y-2">
          <BookOpenCheck className="w-10 h-10 mx-auto text-emerald-600" />
          <p className="font-display font-semibold text-base">All accounts clear</p>
          <p className="text-sm text-slate-500">There is zero pending udhaar right now.</p>
        </div>
      ) : tab === 'customers' ? (
        <div className="space-y-3">
          {udhaarByCustomer.map(({ customer, pendingBills: cBills, due }) => (
            <section
              key={customer.id}
              className="dm-card rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-base truncate">{customer.name}</h2>
                  <p className="text-xs text-slate-500 font-mono-num">
                    {customer.phone} · {cBills.length} pending bill{cBills.length > 1 ? 's' : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-lg font-bold font-mono-num text-red-700 dark:text-red-400">
                    {formatINR(due, currency)}
                  </p>
                  <p className="text-[11px] text-slate-500">Pending udhaar</p>
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800 pt-1">
                {cBills.map((b) => (
                  <div key={b.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-mono-num font-semibold">
                        #{b.billNumber} · Total {formatINR(b.grandTotal, currency)} · Paid {formatINR(b.amountPaid, currency)}
                      </p>
                      <p className="text-slate-500">
                        Due <strong className="font-mono-num text-red-700 dark:text-red-400">{formatINR(b.remainingBalance, currency)}</strong> · {b.paymentStatus} · {formatDateTime(b.createdAtMs)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPayBill(b);
                        setPayAmount(b.remainingBalance);
                        setPayReqId(makeId('pay'));
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <IndianRupee className="w-3.5 h-3.5" /> Collect
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <section className="dm-card rounded-2xl p-4 divide-y divide-slate-100 dark:divide-slate-800">
          {filteredBills.map((b) => (
            <div key={b.id} className="py-3 flex items-center justify-between gap-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium truncate">
                  {b.customerName} · <span className="font-mono-num">#{b.billNumber}</span>
                </p>
                <p className="text-xs text-slate-500 font-mono-num">
                  Total {formatINR(b.grandTotal, currency)} · Paid {formatINR(b.amountPaid, currency)} · {b.paymentStatus} · {formatDateTime(b.createdAtMs)}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono-num font-bold text-red-700 dark:text-red-400">
                  {formatINR(b.remainingBalance, currency)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPayBill(b);
                    setPayAmount(b.remainingBalance);
                    setPayReqId(makeId('pay'));
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                >
                  Collect
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {payBill && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="dm-card rounded-2xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Collect Udhaar · #{payBill.billNumber}</h2>
              <button type="button" onClick={() => setPayBill(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCollect} className="space-y-3">
              <p className="text-xs text-slate-500">
                Customer: <strong className="text-slate-900 dark:text-white">{payBill.customerName}</strong> · Pending:{' '}
                <strong className="font-mono-num text-red-700 dark:text-red-400">{formatINR(payBill.remainingBalance, currency)}</strong>
              </p>
              <input
                type="number"
                min="0.01"
                max={payBill.remainingBalance}
                step="0.01"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num font-semibold"
              />
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="other">Other</option>
              </select>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="Reference number (optional)"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs font-mono-num"
              />
              <button
                type="submit"
                disabled={paying}
                className="w-full min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold disabled:opacity-60"
              >
                {paying ? 'Recording...' : 'Confirm Payment'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
