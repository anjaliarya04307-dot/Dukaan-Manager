import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Truck,
  Edit2,
  Trash2,
  Loader2,
  X,
  IndianRupee,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  archiveSupplier,
  createPurchaseTransaction,
  createSupplier,
  fetchProducts,
  fetchPurchases,
  fetchSuppliers,
  recordSupplierPaymentTransaction,
  updateSupplier,
} from '../services/shopDataService';
import { PaymentMethod, Product, Purchase, Supplier } from '../types/models';
import { formatDateTime, formatINR, makeId, roundMoney } from '../utils/format';
import { ConfirmDialog } from '../components/common/ConfirmDialog';

export const SuppliersPage: React.FC = () => {
  const { shop, firebaseUser, dataVersion, bumpDataVersion } = useAuth();
  const { showToast } = useToast();

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Purchase entry modal
  const [purchOpen, setPurchOpen] = useState(false);
  const [purchProductId, setPurchProductId] = useState('');
  const [purchQty, setPurchQty] = useState(10);
  const [purchUnitCost, setPurchUnitCost] = useState(0);
  const [purchPaid, setPurchPaid] = useState(0);
  const [purchMethod, setPurchMethod] = useState<PaymentMethod>('cash');
  const [purchNotes, setPurchNotes] = useState('');
  const [purchReqId, setPurchReqId] = useState('');
  const [submittingPurch, setSubmittingPurch] = useState(false);

  // Pay supplier modal
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('upi');
  const [payRef, setPayRef] = useState('');
  const [payReqId, setPayReqId] = useState('');
  const [paying, setPaying] = useState(false);

  const loadAll = useCallback(async () => {
    if (!shop || !firebaseUser) return;
    setLoading(true);
    try {
      const [supps, prods, purchList] = await Promise.all([
        fetchSuppliers(shop.id, firebaseUser.uid),
        fetchProducts(shop.id, firebaseUser.uid),
        fetchPurchases(shop.id, firebaseUser.uid),
      ]);
      setSuppliers(supps);
      setProducts(prods);
      setPurchases(purchList);
      if (prods.length > 0 && !purchProductId) {
        setPurchProductId(prods[0].id);
        setPurchUnitCost(prods[0].purchasePrice);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load suppliers.', 'error');
    } finally {
      setLoading(false);
    }
  }, [shop, firebaseUser, purchProductId, showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll, dataVersion]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.phone.includes(q)
    );
  }, [suppliers, search]);

  const selected = useMemo(
    () => suppliers.find((s) => s.id === selectedId) || null,
    [suppliers, selectedId]
  );
  const supplierPurchases = useMemo(
    () => (selected ? purchases.filter((p) => p.supplierId === selected.id) : []),
    [selected, purchases]
  );

  const openPurchaseModal = (s: Supplier) => {
    setSelectedId(s.id);
    const prod = products.find((p) => p.id === purchProductId) || products[0];
    if (prod) {
      setPurchProductId(prod.id);
      setPurchUnitCost(prod.purchasePrice);
      setPurchPaid(roundMoney(prod.purchasePrice * 10));
    }
    setPurchQty(10);
    setPurchNotes('');
    setPurchReqId(makeId('po'));
    setPurchOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !firebaseUser) return;
    setSaving(true);
    try {
      if (editing) {
        await updateSupplier(editing.id, { name, phone, address, notes });
        showToast(`Supplier "${name.trim()}" updated.`);
      } else {
        const created = await createSupplier(shop.id, firebaseUser.uid, { name, phone, address, notes });
        setSelectedId(created.id);
        showToast(`Supplier "${created.name}" added.`);
      }
      setFormOpen(false);
      bumpDataVersion();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save supplier.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !firebaseUser || !selected || submittingPurch) return;
    setSubmittingPurch(true);
    try {
      const po = await createPurchaseTransaction({
        clientRequestId: purchReqId,
        shopId: shop.id,
        ownerUid: firebaseUser.uid,
        supplierId: selected.id,
        items: [{ productId: purchProductId, quantity: purchQty, unitCost: purchUnitCost }],
        amountPaid: purchPaid,
        method: purchMethod,
        notes: purchNotes,
      });
      showToast(`Purchase ${po.purchaseNumber} recorded. Stock increased.`);
      setPurchOpen(false);
      bumpDataVersion();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Purchase entry failed.', 'error');
    } finally {
      setSubmittingPurch(false);
    }
  };

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !firebaseUser || !selected || paying) return;
    setPaying(true);
    try {
      await recordSupplierPaymentTransaction({
        clientRequestId: payReqId,
        shopId: shop.id,
        ownerUid: firebaseUser.uid,
        supplierId: selected.id,
        amount: payAmount,
        method: payMethod,
        transactionRef: payRef,
        notes: '',
      });
      showToast(`Paid ${formatINR(payAmount, shop.currencySymbol || '₹')} to ${selected.name}.`);
      setPayOpen(false);
      setPayRef('');
      bumpDataVersion();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Supplier payment failed.', 'error');
    } finally {
      setPaying(false);
    }
  };

  const currency = shop?.currencySymbol || '₹';
  const purchTotal = roundMoney((Number(purchQty) || 0) * (Number(purchUnitCost) || 0));

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search supplier name or phone..."
            className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setName('');
            setPhone('');
            setAddress('');
            setNotes('');
            setFormOpen(true);
          }}
          className="min-h-[44px] px-4 rounded-xl btn-royal-gold text-sm flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" /> Add Supplier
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
              <Truck className="w-9 h-9 mx-auto text-slate-400" />
              <p className="font-display font-semibold text-sm">No suppliers added yet</p>
              <p className="text-xs text-slate-500">Add suppliers to record stock purchases and track payables.</p>
            </div>
          ) : (
            filtered.map((s) => (
              <div
                key={s.id}
                onClick={() => setSelectedId(s.id)}
                className={`cursor-pointer bg-white dark:bg-slate-900 border rounded-2xl p-4 flex items-center justify-between gap-3 ${
                  selectedId === s.id
                    ? 'border-[#9a7412] dark:border-[#d4af37]'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="min-w-0">
                  <p className="font-display font-semibold text-sm truncate">{s.name}</p>
                  <p className="text-xs text-slate-500 font-mono-num">{s.phone}</p>
                  <p className="text-xs text-slate-500 mt-1 font-mono-num">
                    Purchased {formatINR(s.totalPurchases, currency)}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p
                    className={`text-sm font-bold font-mono-num ${
                      s.remainingBalance > 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {formatINR(s.remainingBalance, currency)}
                  </p>
                  <p className="text-[11px] text-slate-500">Payable</p>
                </div>
              </div>
            ))
          )}
        </section>

        <section className="lg:col-span-7 dm-card rounded-2xl p-4 sm:p-5">
          {!selected ? (
            <p className="py-16 text-center text-sm text-slate-500">
              Select a supplier to record purchases, update stock, or pay balance.
            </p>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h2 className="font-display font-bold text-lg">{selected.name}</h2>
                  <p className="text-xs text-slate-500 font-mono-num">
                    {selected.phone}
                    {selected.address ? ` · ${selected.address}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={products.length === 0}
                    onClick={() => openPurchaseModal(selected)}
                    className="min-h-[38px] px-3 rounded-xl btn-royal-gold text-xs flex items-center gap-1 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" /> Record Purchase
                  </button>
                  {selected.remainingBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayAmount(selected.remainingBalance);
                        setPayReqId(makeId('spay'));
                        setPayOpen(true);
                      }}
                      className="min-h-[38px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <IndianRupee className="w-3.5 h-3.5" /> Pay Balance
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(selected);
                      setName(selected.name);
                      setPhone(selected.phone);
                      setAddress(selected.address || '');
                      setNotes(selected.notes || '');
                      setFormOpen(true);
                    }}
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700"
                    aria-label="Edit supplier"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(selected)}
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400"
                    aria-label="Archive supplier"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Total purchases</p>
                  <p className="font-bold font-mono-num">{formatINR(selected.totalPurchases, currency)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Payments made</p>
                  <p className="font-bold font-mono-num text-emerald-700 dark:text-emerald-400">
                    {formatINR(selected.totalPaid, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Remaining payable</p>
                  <p className="font-bold font-mono-num text-amber-700 dark:text-amber-400">
                    {formatINR(selected.remainingBalance, currency)}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="font-display font-semibold text-sm">Purchase history ({supplierPurchases.length})</h3>
                {supplierPurchases.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">No purchases recorded from this supplier yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 lg:max-h-72 lg:overflow-y-auto">
                    {supplierPurchases.map((po) => (
                      <div key={po.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-semibold font-mono-num">
                            {po.purchaseNumber} · {formatINR(po.totalAmount, currency)}
                          </p>
                          <p className="text-slate-500 font-mono-num">
                            Paid {formatINR(po.amountPaid, currency)} · Due {formatINR(po.remainingBalance, currency)} · {formatDateTime(po.createdAtMs)}
                          </p>
                        </div>
                        <span className="font-medium capitalize text-slate-600 dark:text-slate-300">
                          {po.paymentStatus}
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

      {/* Add/Edit Supplier Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="dm-card rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">{editing ? 'Edit Supplier' : 'Add Supplier'}</h2>
              <button type="button" onClick={() => setFormOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveSupplier} className="space-y-3">
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Supplier / Distributor name *" className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              <input type="tel" inputMode="numeric" required maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} placeholder="10-digit Phone *" className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
              <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes" className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm" />
              <button type="submit" disabled={saving} className="w-full min-h-[44px] rounded-xl btn-royal-gold text-sm">
                {saving ? 'Saving...' : 'Save Supplier'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Record Purchase Modal */}
      {purchOpen && selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="dm-card rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Purchase from {selected.name}</h2>
              <button type="button" onClick={() => setPurchOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSavePurchase} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Product</label>
                <select
                  value={purchProductId}
                  onChange={(e) => {
                    const p = products.find((x) => x.id === e.target.value);
                    setPurchProductId(e.target.value);
                    if (p) setPurchUnitCost(p.purchasePrice);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.stockQty} {p.unit})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Quantity (+ stock)</label>
                  <input type="number" min="0.01" step="0.01" required value={purchQty} onChange={(e) => setPurchQty(Number(e.target.value))} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Unit cost (₹)</label>
                  <input type="number" min={0} step="0.01" required value={purchUnitCost} onChange={(e) => setPurchUnitCost(Number(e.target.value))} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Total purchase value: <strong className="font-mono-num text-slate-900 dark:text-white">{formatINR(purchTotal, currency)}</strong>
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Amount paid (₹)</label>
                  <input type="number" min={0} max={purchTotal} step="0.01" value={purchPaid} onChange={(e) => setPurchPaid(Number(e.target.value))} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Method</label>
                  <select value={purchMethod} onChange={(e) => setPurchMethod(e.target.value as PaymentMethod)} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="card">Card</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <input type="text" value={purchNotes} onChange={(e) => setPurchNotes(e.target.value)} placeholder="Notes (optional)" className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs" />
              <button type="submit" disabled={submittingPurch} className="w-full min-h-[44px] rounded-xl btn-royal-gold text-sm">
                {submittingPurch ? 'Saving...' : 'Save Purchase & Add Stock'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Pay Supplier Modal */}
      {payOpen && selected && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="dm-card rounded-2xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Pay {selected.name}</h2>
              <button type="button" onClick={() => setPayOpen(false)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handlePaySupplier} className="space-y-3">
              <p className="text-xs text-slate-500">Payable balance: <strong className="font-mono-num">{formatINR(selected.remainingBalance, currency)}</strong></p>
              <input type="number" min="0.01" max={selected.remainingBalance} step="0.01" required value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num" />
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm">
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="card">Card</option>
                <option value="other">Other</option>
              </select>
              <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Reference number (optional)" className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs font-mono-num" />
              <button type="submit" disabled={paying} className="w-full min-h-[44px] rounded-xl bg-emerald-700 text-white text-sm font-semibold">
                {paying ? 'Paying...' : 'Record Outgoing Payment'}
              </button>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={`Archive "${deleteTarget?.name}"?`}
        description="Past purchase orders and payments to this supplier remain preserved."
        confirmLabel="Archive"
        tone="danger"
        loading={deleting}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await archiveSupplier(deleteTarget.id);
            setDeleteTarget(null);
            setSelectedId(null);
            bumpDataVersion();
            await loadAll();
            showToast('Supplier archived.');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Failed to archive supplier.', 'error');
          } finally {
            setDeleting(false);
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
