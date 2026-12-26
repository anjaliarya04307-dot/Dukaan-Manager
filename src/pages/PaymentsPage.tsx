import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Loader2, Plus, Search, Wallet, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  fetchBills,
  fetchPayments,
  recordBillPaymentTransaction,
} from '../services/shopDataService';
import { Bill, Payment, PaymentMethod } from '../types/models';
import { formatDateTime, formatINR, makeId, roundMoney } from '../utils/format';

export const PaymentsPage: React.FC = () => {
  const { shop, firebaseUser, dataVersion, bumpDataVersion } = useAuth();
  const { showToast } = useToast();

  const [payments, setPayments] = useState<Payment[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [dirFilter, setDirFilter] = useState<'all' | 'received' | 'outgoing'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [billId, setBillId] = useState('');
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [txRef, setTxRef] = useState('');
  const [notes, setNotes] = useState('');
  const [reqId, setReqId] = useState('');
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    if (!shop || !firebaseUser) return;
    setLoading(true);
    try {
      const [payList, billList] = await Promise.all([
        fetchPayments(shop.id, firebaseUser.uid),
        fetchBills(shop.id, firebaseUser.uid),
      ]);
      setPayments(payList);
      setBills(billList.filter((b) => b.remainingBalance > 0));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load payments.', 'error');
    } finally {
      setLoading(false);
    }
  }, [shop, firebaseUser, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll, dataVersion]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (dirFilter !== 'all' && p.direction !== dirFilter) return false;
      if (!q) return true;
      return (
        p.partyName.toLowerCase().includes(q) ||
        (p.relatedBillNumber || '').toLowerCase().includes(q) ||
        (p.transactionRef || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q)
      );
    });
  }, [payments, dirFilter, search]);

  const totalReceived = useMemo(
    () => roundMoney(payments.filter((p) => p.direction === 'received').reduce((s, p) => s + p.amount, 0)),
    [payments]
  );
  const totalOutgoing = useMemo(
    () => roundMoney(payments.filter((p) => p.direction === 'outgoing').reduce((s, p) => s + p.amount, 0)),
    [payments]
  );

  const openModal = () => {
    const first = bills[0];
    setBillId(first?.id || '');
    setAmount(first?.remainingBalance || 0);
    setTxRef('');
    setNotes('');
    setReqId(makeId('pay'));
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !firebaseUser || !billId || saving) return;
    setSaving(true);
    try {
      await recordBillPaymentTransaction({
        clientRequestId: reqId,
        shopId: shop.id,
        ownerUid: firebaseUser.uid,
        billId,
        amount,
        method,
        transactionRef: txRef,
        notes,
      });
      showToast(`Recorded payment of ${formatINR(amount, shop.currencySymbol || '₹')}.`);
      setModalOpen(false);
      bumpDataVersion();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to record payment.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const currency = shop?.currencySymbol || '₹';

  return (
    <div className="space-y-4">
      {/* Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="dm-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">Total received</p>
          <p className="font-mono-num font-bold text-xl text-emerald-700 dark:text-emerald-400 mt-1">
            {formatINR(totalReceived, currency)}
          </p>
        </div>
        <div className="dm-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">Total outgoing</p>
          <p className="font-mono-num font-bold text-xl text-red-700 dark:text-red-400 mt-1">
            {formatINR(totalOutgoing, currency)}
          </p>
        </div>
        <div className="dm-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">Net cash flow</p>
          <p className="font-mono-num font-bold text-xl mt-1">
            {formatINR(roundMoney(totalReceived - totalOutgoing), currency)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3 justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search party, bill #, reference..."
            className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
            {(['all', 'received', 'outgoing'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setDirFilter(k)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold capitalize whitespace-nowrap ${
                  dirFilter === k
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={bills.length === 0}
            onClick={openModal}
            className="min-h-[44px] px-4 rounded-xl btn-royal-gold text-sm flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Record Payment
          </button>
        </div>
      </div>

      {/* History */}
      <section className="dm-card rounded-2xl p-4">
        {loading ? (
          <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#9a7412] dark:text-[#d4af37]" /></div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <Wallet className="w-9 h-9 mx-auto text-slate-400" />
            <p className="font-display font-semibold text-sm">No payments recorded</p>
            <p className="text-xs text-slate-500">Payments from bills, udhaar collections, and supplier orders appear here.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((p) => (
              <div key={p.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      p.direction === 'received'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                        : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                    }`}
                  >
                    {p.direction === 'received' ? (
                      <ArrowDownLeft className="w-4 h-4" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium truncate">
                      {p.partyName}
                      {p.relatedBillNumber ? ` · #${p.relatedBillNumber}` : ''}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {p.direction === 'received' ? 'Received' : 'Outgoing'} · {p.method.replace('_', ' ')} · {formatDateTime(p.createdAtMs)}
                      {p.transactionRef ? ` · Ref ${p.transactionRef}` : ''}
                    </p>
                  </div>
                </div>
                <span
                  className={`font-mono-num font-bold shrink-0 ${
                    p.direction === 'received'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-red-400'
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="dm-card rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Record Bill Payment</h2>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Pending bill</label>
                <select
                  value={billId}
                  onChange={(e) => {
                    setBillId(e.target.value);
                    const b = bills.find((x) => x.id === e.target.value);
                    if (b) setAmount(b.remainingBalance);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                >
                  {bills.map((b) => (
                    <option key={b.id} value={b.id}>
                      #{b.billNumber} · {b.customerName} (Due {formatINR(b.remainingBalance, currency)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Amount (₹)</label>
                  <input type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Method</label>
                  <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <input type="text" value={txRef} onChange={(e) => setTxRef(e.target.value)} placeholder="Transaction reference (optional)" className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs font-mono-num" />
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs" />
              <button type="submit" disabled={saving} className="w-full min-h-[44px] rounded-xl btn-royal-gold text-sm">
                {saving ? 'Recording...' : 'Save Payment'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
