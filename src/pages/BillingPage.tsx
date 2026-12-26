import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Minus,
  Trash2,
  Printer,
  Share2,
  CheckCircle2,
  Loader2,
  Search,
  ReceiptIndianRupee,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  createBillTransaction,
  createCustomer,
  fetchBillItems,
  fetchBills,
  fetchCustomers,
  fetchProducts,
} from '../services/shopDataService';
import { Bill, BillItem, Customer, PaymentMethod, Product } from '../types/models';
import { formatDateTime, formatINR, makeId, roundMoney } from '../utils/format';

interface CartRow {
  product: Product;
  quantity: number;
  sellingPrice: number;
  discount: number;
}

interface BillingPageProps {
  draftRequest?: { productName?: string; quantity?: number; customerName?: string } | null;
  onClearDraft?: () => void;
}

export const BillingPage: React.FC<BillingPageProps> = ({ draftRequest, onClearDraft }) => {
  const { shop, firebaseUser, appSettings, dataVersion, bumpDataVersion } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'new' | 'history'>('new');
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [allBillItems, setAllBillItems] = useState<BillItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickPhone, setQuickPhone] = useState('');
  const [savingCust, setSavingCust] = useState(false);

  const [productQuery, setProductQuery] = useState('');
  const [billSearch, setBillSearch] = useState('');
  const [cart, setCart] = useState<CartRow[]>([]);
  const [billDiscount, setBillDiscount] = useState(0);
  const [taxPercent, setTaxPercent] = useState(() => shop?.defaultGstPercent || 0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [amountPaid, setAmountPaid] = useState(0);
  const [paidEdited, setPaidEdited] = useState(false);
  const [notes, setNotes] = useState('');
  const [clientRequestId, setClientRequestId] = useState(() => makeId('bill'));
  const [submitting, setSubmitting] = useState(false);

  const [invoiceModal, setInvoiceModal] = useState<{ bill: Bill; items: BillItem[] } | null>(null);

  const loadData = useCallback(async () => {
    if (!shop || !firebaseUser) return;
    setLoading(true);
    try {
      const [prods, custs, billList, itemList] = await Promise.all([
        fetchProducts(shop.id, firebaseUser.uid),
        fetchCustomers(shop.id, firebaseUser.uid),
        fetchBills(shop.id, firebaseUser.uid),
        fetchBillItems(shop.id, firebaseUser.uid),
      ]);
      setProducts(prods);
      setCustomers(custs);
      setBills(billList);
      setAllBillItems(itemList);
      if (custs.length > 0) {
        setSelectedCustomerId((prev) =>
          prev && custs.some((c) => c.id === prev) ? prev : custs[0].id
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load billing data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [shop, firebaseUser, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData, dataVersion]);

  useEffect(() => {
    if (!draftRequest || products.length === 0) return;
    if (draftRequest.productName) {
      const match = products.find((p) =>
        p.name.toLowerCase().includes(draftRequest.productName!.toLowerCase())
      );
      if (match) {
        setCart([{ product: match, quantity: Math.max(1, draftRequest.quantity || 1), sellingPrice: match.sellingPrice, discount: 0 }]);
        setClientRequestId(makeId('bill'));
      }
    }
    if (draftRequest.customerName) {
      const cust = customers.find((c) =>
        c.name.toLowerCase().includes(draftRequest.customerName!.toLowerCase())
      );
      if (cust) setSelectedCustomerId(cust.id);
    }
    setTab('new');
    onClearDraft?.();
  }, [draftRequest, products, customers, onClearDraft]);

  const subtotal = useMemo(
    () =>
      roundMoney(
        cart.reduce(
          (sum, row) => sum + Math.max(0, row.quantity * row.sellingPrice - row.discount),
          0
        )
      ),
    [cart]
  );

  const effectiveDiscount = roundMoney(Math.max(0, Math.min(subtotal, Number(billDiscount) || 0)));
  const taxable = roundMoney(subtotal - effectiveDiscount);
  const taxAmount = shop?.gstEnabled ? roundMoney((taxable * (Number(taxPercent) || 0)) / 100) : 0;
  const grandTotal = roundMoney(taxable + taxAmount);
  const effectivePaid = paidEdited ? roundMoney(Math.max(0, Number(amountPaid) || 0)) : grandTotal;
  const remainingUdhaar = roundMoney(Math.max(0, grandTotal - effectivePaid));

  const addToCart = (p: Product) => {
    setClientRequestId(makeId('bill'));
    setCart((prev) => {
      const idx = prev.findIndex((r) => r.product.id === p.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { product: p, quantity: 1, sellingPrice: p.sellingPrice, discount: 0 }];
    });
  };

  const handleQuickAddCustomer = async () => {
    if (!shop || !firebaseUser) return;
    setSavingCust(true);
    try {
      const created = await createCustomer(shop.id, firebaseUser.uid, {
        name: quickName,
        phone: quickPhone,
        address: '',
        notes: '',
      });
      setCustomers((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedCustomerId(created.id);
      setQuickName('');
      setQuickPhone('');
      setAddingCustomer(false);
      bumpDataVersion();
      showToast(`Customer "${created.name}" added.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add customer.', 'error');
    } finally {
      setSavingCust(false);
    }
  };

  const handleSaveBill = async () => {
    if (!shop || !firebaseUser || submitting) return;
    if (!selectedCustomerId) {
      showToast('Please select or add a customer first.', 'error');
      return;
    }
    if (cart.length === 0) {
      showToast('Add at least one product to generate a bill.', 'error');
      return;
    }
    if (effectivePaid > grandTotal) {
      showToast('Amount paid cannot exceed the grand total.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const { bill, billItems } = await createBillTransaction({
        clientRequestId,
        shopId: shop.id,
        ownerUid: firebaseUser.uid,
        customerId: selectedCustomerId,
        items: cart.map((r) => ({
          productId: r.product.id,
          quantity: r.quantity,
          sellingPrice: r.sellingPrice,
          discount: r.discount,
        })),
        billDiscount: effectiveDiscount,
        taxPercent: shop.gstEnabled ? taxPercent : 0,
        amountPaid: effectivePaid,
        paymentMethod,
        notes,
        allowNegativeOverride: Boolean(appSettings?.allowNegativeStock),
      });

      showToast(`Bill #${bill.billNumber} saved (${bill.paymentStatus}).`);
      setInvoiceModal({ bill, items: billItems });
      setCart([]);
      setBillDiscount(0);
      setPaidEdited(false);
      setAmountPaid(0);
      setNotes('');
      setClientRequestId(makeId('bill'));
      bumpDataVersion();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save bill.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openBillInvoice = (b: Bill) => {
    setInvoiceModal({
      bill: b,
      items: allBillItems.filter((it) => it.billId === b.id),
    });
  };

  const shareBill = (bill: Bill, items: BillItem[]) => {
    const currency = shop?.currencySymbol || '₹';
    const lines = items
      .map((i) => `• ${i.productName} (${i.quantity} ${i.unit}) = ${formatINR(i.lineTotal, currency)}`)
      .join('\n');
    const text = [
      shop?.shopName || 'Dukaan Manager',
      `Bill #${bill.billNumber} · ${formatDateTime(bill.createdAtMs)}`,
      `Customer: ${bill.customerName}`,
      lines,
      `Total: ${formatINR(bill.grandTotal, currency)}`,
      `Paid: ${formatINR(bill.amountPaid, currency)}`,
      `Udhaar: ${formatINR(bill.remainingBalance, currency)}`,
      `Status: ${bill.paymentStatus.toUpperCase()}`,
    ]
      .filter(Boolean)
      .join('\n');

    if (navigator.share) {
      navigator.share({ title: `Bill #${bill.billNumber}`, text }).catch(() => {});
    } else {
      const phone = bill.customerPhone ? `91${bill.customerPhone}` : '';
      const a = document.createElement('a');
      a.href = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  };

  const currency = shop?.currencySymbol || '₹';
  const matchedProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q)
    );
  }, [products, productQuery]);

  const filteredBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return bills;
    return bills.filter(
      (b) =>
        b.billNumber.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        (b.customerPhone || '').includes(q)
    );
  }, [bills, billSearch]);

  if (loading) {
    return (
      <div className="py-16 flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-[#9a7412] dark:text-[#d4af37]" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setTab('new')}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold whitespace-nowrap ${
              tab === 'new'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            New Bill
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold whitespace-nowrap ${
              tab === 'history'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Bill History ({bills.length})
          </button>
        </div>
      </div>

      {tab === 'new' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start no-print">
          {/* Left: Customer & Product selector */}
          <div className="lg:col-span-7 space-y-4">
            <section className="dm-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-bold text-sm">1. Customer</h2>
                <button
                  type="button"
                  onClick={() => setAddingCustomer(!addingCustomer)}
                  className="text-xs font-semibold text-[#8c6910] dark:text-[#f2dda0] hover:underline whitespace-nowrap"
                >
                  {addingCustomer ? 'Cancel' : '+ Quick add customer'}
                </button>
              </div>

              {addingCustomer ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={quickName}
                    onChange={(e) => setQuickName(e.target.value)}
                    placeholder="Customer name"
                    className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                  />
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={quickPhone}
                    onChange={(e) => setQuickPhone(e.target.value.replace(/\D/g, ''))}
                    placeholder="10-digit phone"
                    className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num"
                  />
                  <button
                    type="button"
                    disabled={savingCust}
                    onClick={handleQuickAddCustomer}
                    className="min-h-[44px] px-4 rounded-xl btn-royal-gold text-sm disabled:opacity-60"
                  >
                    {savingCust ? 'Saving...' : 'Save Customer'}
                  </button>
                </div>
              ) : (
                <select
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                >
                  <option value="">-- Select customer --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.phone}
                      {c.outstandingUdhaar > 0 ? ` (Udhaar: ${formatINR(c.outstandingUdhaar, currency)})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </section>

            <section className="dm-card rounded-2xl p-4 space-y-3">
              <h2 className="font-display font-bold text-sm">2. Select products</h2>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder="Search product name or SKU..."
                  className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>

              {matchedProducts.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  No products available. Add products first to start billing.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 lg:max-h-[420px] lg:overflow-y-auto">
                  {matchedProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addToCart(p)}
                      className="text-left min-h-[56px] p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#9a7412] dark:hover:border-[#d4af37] flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-sm truncate">{p.name}</p>
                        <p
                          className={`text-xs font-mono-num ${
                            p.stockQty <= p.minStockAlert ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500'
                          }`}
                        >
                          Stock: {p.stockQty} {p.unit}
                        </p>
                      </div>
                      <span className="font-mono-num font-bold text-sm text-[#8c6910] dark:text-[#f2dda0] shrink-0">
                        {formatINR(p.sellingPrice, currency)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right: Bill summary & checkout */}
          <section className="lg:col-span-5 dm-card rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="font-display font-bold text-sm">3. Bill summary ({cart.length} items)</h2>

            {cart.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 space-y-1">
                <ReceiptIndianRupee className="w-8 h-8 mx-auto text-slate-400" />
                <p>Tap products to add them to this bill.</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 lg:max-h-72 lg:overflow-y-auto">
                {cart.map((row, idx) => (
                  <div key={row.product.id} className="py-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-sm truncate">{row.product.name}</p>
                        <p className="text-xs text-slate-500 font-mono-num">
                          {formatINR(row.sellingPrice, currency)} / {row.product.unit} · Line{' '}
                          {formatINR(roundMoney(Math.max(0, row.quantity * row.sellingPrice - row.discount)), currency)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setClientRequestId(makeId('bill'));
                          setCart((prev) => prev.filter((_, i) => i !== idx));
                        }}
                        aria-label={`Remove ${row.product.name}`}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-red-700 hover:bg-red-50 dark:hover:bg-red-950/60"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setClientRequestId(makeId('bill'));
                          setCart((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, quantity: Math.max(1, r.quantity - 1) } : r
                            )
                          );
                        }}
                        className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={row.quantity}
                        onChange={(e) => {
                          const val = Math.max(0.01, Number(e.target.value) || 1);
                          setClientRequestId(makeId('bill'));
                          setCart((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, quantity: val } : r))
                          );
                        }}
                        aria-label="Quantity"
                        className="w-16 h-9 px-2 text-center rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setClientRequestId(makeId('bill'));
                          setCart((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, quantity: r.quantity + 1 } : r
                            )
                          );
                        }}
                        className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.discount}
                        onChange={(e) => {
                          setClientRequestId(makeId('bill'));
                          setCart((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, discount: Math.max(0, Number(e.target.value) || 0) } : r
                            )
                          );
                        }}
                        placeholder="Disc ₹"
                        aria-label="Item discount"
                        className="ml-auto w-24 h-9 px-2 text-right rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-xs font-mono-num"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Subtotal</span>
                <span className="font-mono-num font-semibold">{formatINR(subtotal, currency)}</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Bill discount (₹)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={billDiscount}
                  onChange={(e) => {
                    setClientRequestId(makeId('bill'));
                    setBillDiscount(Math.max(0, Number(e.target.value) || 0));
                  }}
                  className="w-28 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-right text-sm font-mono-num"
                />
              </div>

              {shop?.gstEnabled && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">GST (%)</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={28}
                      value={taxPercent}
                      onChange={(e) => {
                        setClientRequestId(makeId('bill'));
                        setTaxPercent(Math.min(28, Math.max(0, Number(e.target.value) || 0)));
                      }}
                      className="w-16 h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-right text-sm font-mono-num"
                    />
                    <span className="text-xs font-mono-num text-slate-500">
                      {formatINR(taxAmount, currency)}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex justify-between items-baseline text-base font-bold border-t border-slate-200 dark:border-slate-700 pt-2.5">
                <span>Grand total</span>
                <span className="font-mono-num">{formatINR(grandTotal, currency)}</span>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Payment method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full min-h-[44px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm scroll-mb-28"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Amount paid (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={grandTotal}
                    step="0.01"
                    value={effectivePaid}
                    onChange={(e) => {
                      setPaidEdited(true);
                      setClientRequestId(makeId('bill'));
                      setAmountPaid(Math.max(0, Number(e.target.value) || 0));
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num font-semibold scroll-mb-28"
                  />
                </div>
              </div>

              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Remaining udhaar</span>
                <span
                  className={`font-mono-num font-semibold ${
                    remainingUdhaar > 0
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {formatINR(remainingUdhaar, currency)} ·{' '}
                  {remainingUdhaar === 0 ? 'Paid' : effectivePaid > 0 ? 'Partially Paid' : 'Unpaid'}
                </span>
              </div>

              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Bill note (optional)"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs scroll-mb-28"
              />

              <button
                type="button"
                disabled={submitting || cart.length === 0}
                onClick={handleSaveBill}
                className="w-full min-h-[48px] rounded-xl btn-royal-gold disabled:opacity-60 text-sm flex items-center justify-center gap-2 transition-colors scroll-mb-28"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Save & Generate Bill
              </button>
            </div>
          </section>
        </div>
      ) : (
        <section className="dm-card rounded-2xl p-4 space-y-3 no-print">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={billSearch}
              onChange={(e) => setBillSearch(e.target.value)}
              placeholder="Search bill number, customer name, phone..."
              className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
          </div>

          {filteredBills.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-10">No bills found.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredBills.map((b) => (
                <div
                  key={b.id}
                  onClick={() => openBillInvoice(b)}
                  className="cursor-pointer py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 rounded-xl transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">
                      {b.customerName} · <span className="font-mono-num">#{b.billNumber}</span>
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {formatDateTime(b.createdAtMs)} · {b.paymentMethod.replace('_', ' ')}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono-num font-bold text-sm">{formatINR(b.grandTotal, currency)}</p>
                    <p
                      className={`text-xs font-medium ${
                        b.paymentStatus === 'paid'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : b.paymentStatus === 'partial'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {b.paymentStatus === 'paid'
                        ? 'Paid'
                        : `${b.paymentStatus === 'partial' ? 'Partial' : 'Unpaid'} · Due ${formatINR(b.remainingBalance, currency)}`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Printable Invoice Preview Modal */}
      {invoiceModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-start sm:items-center justify-center p-4 overflow-y-auto overscroll-contain print:bg-white print:p-0 print:static">
          <div className="dm-card rounded-2xl max-w-xl w-full p-6 space-y-5 print:border-0 print:text-black print:bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                <CheckCircle2 className="w-5 h-5" />
                <span>Invoice #{invoiceModal.bill.billNumber}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / PDF
                </button>
                <button
                  type="button"
                  onClick={() => shareBill(invoiceModal.bill, invoiceModal.items)}
                  className="min-h-[38px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" /> WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => setInvoiceModal(null)}
                  aria-label="Close invoice"
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Indian Invoice Layout */}
            <div className="space-y-4 text-sm">
              <div className="flex justify-between gap-4 border-b border-slate-200 dark:border-slate-700 pb-3">
                <div className="flex items-start gap-3">
                  {shop?.logoUrl && (
                    <img
                      src={shop.logoUrl}
                      alt="Shop logo"
                      className="w-12 h-12 rounded-lg object-cover border border-slate-200"
                    />
                  )}
                  <div>
                    <p className="font-display font-bold text-lg leading-tight">{shop?.shopName}</p>
                    {shop?.address && <p className="text-xs text-slate-500 mt-0.5">{shop.address}</p>}
                    <p className="text-xs text-slate-500 font-mono-num">Ph: {shop?.phone}</p>
                    {shop?.gstEnabled && shop?.gstin && (
                      <p className="text-xs text-slate-500 font-mono-num">GSTIN: {shop.gstin}</p>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-semibold font-mono-num">#{invoiceModal.bill.billNumber}</p>
                  <p className="text-xs text-slate-500">{formatDateTime(invoiceModal.bill.createdAtMs)}</p>
                  <p className="text-xs font-medium mt-1">{invoiceModal.bill.customerName}</p>
                  {invoiceModal.bill.customerPhone && (
                    <p className="text-xs text-slate-500 font-mono-num">{invoiceModal.bill.customerPhone}</p>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-700 text-slate-500">
                    <tr>
                      <th className="py-2 pr-2">Item</th>
                      <th className="py-2 px-2 text-right">Qty</th>
                      <th className="py-2 px-2 text-right">Rate</th>
                      <th className="py-2 pl-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {invoiceModal.items.map((it) => (
                      <tr key={it.id}>
                        <td className="py-2 pr-2 font-medium">{it.productName}</td>
                        <td className="py-2 px-2 text-right font-mono-num">
                          {it.quantity} {it.unit}
                        </td>
                        <td className="py-2 px-2 text-right font-mono-num">
                          {formatINR(it.sellingPrice, currency)}
                        </td>
                        <td className="py-2 pl-2 text-right font-mono-num font-semibold">
                          {formatINR(it.lineTotal, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end border-t border-slate-200 dark:border-slate-700 pt-3">
                <div className="w-60 space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Subtotal</span>
                    <span className="font-mono-num">{formatINR(invoiceModal.bill.subtotal, currency)}</span>
                  </div>
                  {(invoiceModal.bill.discountAmount || 0) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Discount</span>
                      <span className="font-mono-num">-{formatINR(invoiceModal.bill.discountAmount || 0, currency)}</span>
                    </div>
                  )}
                  {(invoiceModal.bill.taxAmount || 0) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">GST ({invoiceModal.bill.taxPercent}%)</span>
                      <span className="font-mono-num">{formatINR(invoiceModal.bill.taxAmount || 0, currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-bold pt-1 border-t border-slate-200 dark:border-slate-700">
                    <span>Grand Total</span>
                    <span className="font-mono-num">{formatINR(invoiceModal.bill.grandTotal, currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Paid ({invoiceModal.bill.paymentMethod.replace('_', ' ')})</span>
                    <span className="font-mono-num text-emerald-700 dark:text-emerald-400">
                      {formatINR(invoiceModal.bill.amountPaid, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <span className="text-slate-500">Udhaar Balance</span>
                    <span className="font-mono-num text-red-700 dark:text-red-400">
                      {formatINR(invoiceModal.bill.remainingBalance, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-500">Status</span>
                    <span className="font-semibold capitalize">{invoiceModal.bill.paymentStatus}</span>
                  </div>
                </div>
              </div>

              {appSettings?.invoiceFooterNote && (
                <p className="text-center text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {appSettings.invoiceFooterNote}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
