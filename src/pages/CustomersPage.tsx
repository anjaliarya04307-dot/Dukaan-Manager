import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Users,
  Edit2,
  Trash2,
  Loader2,
  X,
  IndianRupee,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  archiveCustomer,
  createCustomer,
  fetchBills,
  fetchCustomers,
  fetchPayments,
  recordBillPaymentTransaction,
  updateCustomer,
} from '../services/shopDataService';
import { Bill, Customer, Payment, PaymentMethod } from '../types/models';
import { formatDateTime, formatINR, makeId } from '../utils/format';
import { ConfirmDialog } from '../components/common/ConfirmDialog';

export const CustomersPage: React.FC = () => {
  const { shop, firebaseUser, dataVersion, bumpDataVersion } = useAuth();
  const { showToast } = useToast();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);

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
      const [custs, billList, payList] = await Promise.all([
        fetchCustomers(shop.id, firebaseUser.uid),
        fetchBills(shop.id, firebaseUser.uid),
        fetchPayments(shop.id, firebaseUser.uid),
      ]);
      setCustomers(custs);
      setBills(billList);
      setPayments(payList);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load customers.', 'error');
    } finally {
      setLoading(false);
    }
  }, [shop, firebaseUser, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll, dataVersion]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q)
    );
  }, [customers, search]);

  const selected = useMemo(
    () => customers.find((c) => c.id === selectedId) || null,
    [customers, selectedId]
  );

  const customerBills = useMemo(
    () => (selected ? bills.filter((b) => b.customerId === selected.id) : []),
    [selected, bills]
  );
  const customerPayments = useMemo(
    () =>
      selected
        ? payments.filter((p) => p.partyType === 'customer' && p.partyId === selected.id)
        : [],
    [selected, payments]
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setAddress('');
    setNotes('');
    setFormOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setName(c.name);
    setPhone(c.phone);
    setAddress(c.address || '');
    setNotes(c.notes || '');
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !firebaseUser) return;
    setSaving(true);
    try {
      if (editing) {
        await updateCustomer(editing.id, { name, phone, address, notes });
        showToast(`Customer "${name.trim()}" updated.`);
      } else {
        const created = await createCustomer(shop.id, firebaseUser.uid, { name, phone, address, notes });
        setSelectedId(created.id);
        showToast(`Customer "${created.name}" added.`);
      }
      setFormOpen(false);
      bumpDataVersion();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save customer.', 'error');
    } finally {
      setSaving(false);
    }
  };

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
      showToast(`Recorded payment of ${formatINR(payAmount, shop.currencySymbol || '₹')}.`);
      setPayBill(null);
      setPayRef('');
      bumpDataVersion();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not record payment.', 'error');
    } finally {
      setPaying(false);
    }
  };

  const currency = shop?.currencySymbol || '₹';

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer name or phone..."
            className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[44px] px-4 rounded-xl btn-royal-gold text-sm flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" /> Add Customer
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <section className="lg:col-span-5 space-y-2.5">
          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#9a7412] dark:text-[#d4af37]" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="dm-card rounded-2xl p-8 text-center space-y-2">
              <Users className="w-9 h-9 mx-auto text-slate-400" />
              <p className="font-display font-semibold text-sm">No customers found</p>
              <p className="text-xs text-slate-500">Add customers to track purchases, payments, and udhaar.</p>
            </div>
          ) : (
            filtered.map((c) => {
              const active = selectedId === c.id;
              return (
                <div
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`cursor-pointer bg-white dark:bg-slate-900 border rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? 'border-[#9a7412] dark:border-[#d4af37]'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-display font-semibold text-sm truncate">{c.name}</p>
                    <p className="text-xs text-slate-500 font-mono-num">{c.phone}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 font-mono-num">
                      Bought {formatINR(c.totalPurchases, currency)} · Paid {formatINR(c.totalPayments, currency)}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p
                      className={`text-sm font-bold font-mono-num ${
                        c.outstandingUdhaar > 0
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {formatINR(c.outstandingUdhaar, currency)}
                    </p>
                    <p className="text-[11px] text-slate-500">Udhaar</p>
                  </div>
                </div>
              );
            })
          )}
        </section>

        <section className="lg:col-span-7 dm-card rounded-2xl p-4 sm:p-5">
          {!selected ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Select a customer to view full purchase history, payments, and pending udhaar.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h2 className="font-display font-bold text-lg">{selected.name}</h2>
                  <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                    {selected.phone}
                    {selected.address ? ` · ${selected.address}` : ''}
                  </p>
                  {selected.notes && <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{selected.notes}</p>}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEdit(selected)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Edit2 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(selected)}
                    className="min-h-[38px] px-3 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Archive
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Total purchases</p>
                  <p className="font-bold font-mono-num mt-0.5">{formatINR(selected.totalPurchases, currency)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Total paid</p>
                  <p className="font-bold font-mono-num text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatINR(selected.totalPayments, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Outstanding udhaar</p>
                  <p className="font-bold font-mono-num text-red-700 dark:text-red-400 mt-0.5">
                    {formatINR(selected.outstandingUdhaar, currency)}
                  </p>
                </div>
              </div>

              {/* Bills */}
              <div className="space-y-2">
                <h3 className="font-display font-semibold text-sm">Purchase bills ({customerBills.length})</h3>
                {customerBills.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">No bills created for this customer yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 lg:max-h-64 lg:overflow-y-auto">
                    {customerBills.map((b) => (
                      <div key={b.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold font-mono-num">
                            #{b.billNumber} · Total {formatINR(b.grandTotal, currency)}
                          </p>
                          <p className="text-slate-500 font-mono-num mt-0.5">
                            Paid {formatINR(b.amountPaid, currency)} · Balance {formatINR(b.remainingBalance, currency)} · {formatDateTime(b.createdAtMs)}
                          </p>
                        </div>
                        {b.remainingBalance > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPayBill(b);
                              setPayAmount(b.remainingBalance);
                              setPayReqId(makeId('pay'));
                            }}
                            className="min-h-[36px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            <IndianRupee className="w-3.5 h-3.5" /> Collect
                          </button>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Paid</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Payments */}
              <div className="space-y-2">
                <h3 className="font-display font-semibold text-sm">Payment history ({customerPayments.length})</h3>
                {customerPayments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">No payments recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 lg:max-h-48 lg:overflow-y-auto">
                    {customerPayments.map((p) => (
                      <div key={p.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium truncate">{p.notes || 'Payment received'}</p>
                          <p className="text-slate-500">
                            {p.method.replace('_', ' ')} · {formatDateTime(p.createdAtMs)}
                          </p>
                        </div>
                        <span className="font-mono-num font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                          +{formatINR(p.amount, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Add/Edit Customer Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="dm-card rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">
                {editing ? 'Edit Customer' : 'Add Customer'}
              </h2>
              <button type="button" onClick={() => setFormOpen(false)} aria-label="Close" className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Customer name *</label>
                <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul" className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Mobile number *</label>
                <input type="tel" inputMode="numeric" required maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} placeholder="9876543210" className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Address</label>
                <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Notes</label>
                <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setFormOpen(false)} className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm">Cancel</button>
                <button type="submit" disabled={saving} className="min-h-[44px] px-5 rounded-xl btn-royal-gold text-sm disabled:opacity-60">
                  {saving ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Collect Payment Modal */}
      {payBill && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="dm-card rounded-2xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Collect Udhaar · #{payBill.billNumber}</h2>
              <button type="button" onClick={() => setPayBill(null)} aria-label="Close" className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCollect} className="space-y-3">
              <p className="text-xs text-slate-500">
                Pending balance: <strong className="font-mono-num text-slate-900 dark:text-white">{formatINR(payBill.remainingBalance, currency)}</strong>
              </p>
              <div>
                <label className="block text-xs font-medium mb-1">Amount received (₹)</label>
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
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Payment method</label>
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
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Transaction reference (optional)</label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="UPI ref / receipt no"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs font-mono-num"
                />
              </div>
              <button
                type="submit"
                disabled={paying}
                className="w-full min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold disabled:opacity-60"
              >
                {paying ? 'Recording...' : 'Record Payment'}
              </button>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={`Archive "${deleteTarget?.name}"?`}
        description="Past bills and payment history will remain intact for accounting."
        confirmLabel="Archive Customer"
        tone="danger"
        loading={deleting}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await archiveCustomer(deleteTarget.id);
            showToast(`Customer "${deleteTarget.name}" archived.`);
            setDeleteTarget(null);
            setSelectedId(null);
            bumpDataVersion();
            await loadAll();
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Failed to archive customer.', 'error');
          } finally {
            setDeleting(false);
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
