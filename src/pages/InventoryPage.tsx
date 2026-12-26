import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Boxes, Loader2, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  adjustStockTransaction,
  fetchProducts,
  fetchStockMovements,
} from '../services/shopDataService';
import { Product, StockMovement, StockMovementType } from '../types/models';
import { formatDateTime } from '../utils/format';
import { ConfirmDialog } from '../components/common/ConfirmDialog';

export const InventoryPage: React.FC = () => {
  const { shop, firebaseUser, appSettings, dataVersion, bumpDataVersion } = useAuth();
  const { showToast } = useToast();

  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedProductId, setSelectedProductId] = useState('');
  const [adjType, setAdjType] = useState<StockMovementType>('manual_add');
  const [adjQty, setAdjQty] = useState(1);
  const [adjReason, setAdjReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [pendingNegativeConfirm, setPendingNegativeConfirm] = useState(false);

  const loadData = useCallback(async () => {
    if (!shop || !firebaseUser) return;
    setLoading(true);
    try {
      const [prods, movs] = await Promise.all([
        fetchProducts(shop.id, firebaseUser.uid),
        fetchStockMovements(shop.id, firebaseUser.uid),
      ]);
      setProducts(prods);
      setMovements(movs);
      if (prods.length > 0) {
        setSelectedProductId((prev) =>
          prev && prods.some((p) => p.id === prev) ? prev : prods[0].id
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load inventory.', 'error');
    } finally {
      setLoading(false);
    }
  }, [shop, firebaseUser, showToast]);

  useEffect(() => {
    loadData();
  }, [loadData, dataVersion]);

  const executeAdjustment = async (allowNegativeOverride: boolean) => {
    if (!shop || !firebaseUser || !selectedProductId) return;
    setSubmitting(true);
    try {
      const nextStock = await adjustStockTransaction({
        shopId: shop.id,
        ownerUid: firebaseUser.uid,
        productId: selectedProductId,
        type: adjType,
        quantity: adjQty,
        reason: adjReason,
        allowNegativeOverride: Boolean(appSettings?.allowNegativeStock || allowNegativeOverride),
      });
      showToast(`Stock updated. New available balance: ${nextStock}`);
      setAdjReason('');
      setAdjQty(1);
      setPendingNegativeConfirm(false);
      bumpDataVersion();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Stock adjustment failed.';
      if (msg.includes('Insufficient stock') && !allowNegativeOverride) {
        setPendingNegativeConfirm(true);
      } else {
        showToast(msg, 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjReason.trim()) {
      showToast('Please enter a reason for this stock adjustment.', 'error');
      return;
    }
    await executeAdjustment(false);
  };

  const lowStock = products.filter((p) => p.stockQty <= p.minStockAlert);
  const filteredProducts = products.filter((p) =>
    p.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Low Stock Banner */}
      {lowStock.length > 0 && (
        <section className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-2xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Low stock alerts ({lowStock.length} products below minimum)</span>
          </div>
          <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
            {lowStock.map((p) => `${p.name} (${p.stockQty}/${p.minStockAlert} ${p.unit})`).join(' · ')}
          </p>
        </section>
      )}

      {/* Adjustment Form */}
      <form
        onSubmit={handleSubmit}
        className="dm-card rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Boxes className="w-4 h-4 text-[#9a7412] dark:text-[#d4af37]" />
          <h2 className="font-display font-bold text-base">Adjust stock</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Product</label>
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              required
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            >
              {products.length === 0 && <option value="">No products available</option>}
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.stockQty} {p.unit})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Movement type</label>
            <select
              value={adjType}
              onChange={(e) => setAdjType(e.target.value as StockMovementType)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            >
              <option value="manual_add">Stock In (+ Manual Add)</option>
              <option value="return_in">Customer Return (+ Stock)</option>
              <option value="manual_deduct">Stock Out (- Manual Deduct)</option>
              <option value="damaged">Damaged Goods (- Stock)</option>
              <option value="return_out">Returned to Supplier (- Stock)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Quantity</label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={adjQty}
              onChange={(e) => setAdjQty(Number(e.target.value))}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Reason *</label>
            <input
              type="text"
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="e.g. 2 packets returned by Rahul"
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || products.length === 0}
            className="min-h-[44px] px-5 rounded-xl btn-royal-gold text-sm flex items-center gap-2 disabled:opacity-60"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Save Stock Movement
          </button>
        </div>
      </form>

      {/* Current Stock & Movement History side-by-side on desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-5 dm-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-bold text-sm">Current stock ({products.length})</h2>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products..."
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
            />
          </div>

          {loading ? (
            <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#9a7412] dark:text-[#d4af37]" /></div>
          ) : filteredProducts.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No products in inventory yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 lg:max-h-[420px] lg:overflow-y-auto">
              {filteredProducts.map((p) => {
                const isLow = p.stockQty <= p.minStockAlert;
                return (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{p.name}</p>
                      <p className="text-xs text-slate-500">Min alert: {p.minStockAlert} {p.unit}</p>
                    </div>
                    <span
                      className={`font-mono-num font-semibold shrink-0 ${
                        isLow ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {p.stockQty} {p.unit}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 dm-card rounded-2xl p-4 space-y-3">
          <h2 className="font-display font-bold text-sm">Stock movement history</h2>
          {loading ? (
            <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#9a7412] dark:text-[#d4af37]" /></div>
          ) : movements.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-8">No stock movements recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 lg:max-h-[465px] lg:overflow-y-auto">
              {movements.map((m) => (
                <div key={m.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium truncate">
                      {m.productName} · <span className="text-xs text-slate-500">{m.type.replace('_', ' ')}</span>
                    </p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {m.reason} · {formatDateTime(m.createdAtMs)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono-num font-semibold inline-flex items-center gap-0.5 ${
                        m.quantityDelta >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {m.quantityDelta >= 0 ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                      {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </p>
                    <p className="text-xs text-slate-500 font-mono-num">
                      {m.previousStock} → {m.newStock}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={pendingNegativeConfirm}
        title="Allow negative stock?"
        description="This deduction will push available stock below zero. Confirm only if you are authorized to record negative inventory."
        confirmLabel="Allow Negative Stock"
        tone="danger"
        loading={submitting}
        onConfirm={() => executeAdjustment(true)}
        onCancel={() => setPendingNegativeConfirm(false)}
      />
    </div>
  );
};
