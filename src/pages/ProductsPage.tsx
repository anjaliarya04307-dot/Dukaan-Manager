import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  AlertTriangle,
  Package,
  Loader2,
  X,
  ImagePlus,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  archiveProduct,
  createCategory,
  createProduct,
  fetchCategories,
  fetchProducts,
  ProductInput,
  updateProduct,
} from '../services/shopDataService';
import { Category, Product, ProductUnit } from '../types/models';
import { formatDateShort, formatINR } from '../utils/format';
import { compressImageToDataUrl } from '../utils/image';
import { ConfirmDialog } from '../components/common/ConfirmDialog';

const UNITS: ProductUnit[] = ['piece', 'kg', 'gram', 'litre', 'ml', 'packet', 'box', 'dozen'];

const emptyForm: ProductInput = {
  name: '',
  imageUrl: '',
  sku: '',
  barcode: '',
  categoryId: '',
  categoryName: 'General',
  purchasePrice: 0,
  sellingPrice: 0,
  stockQty: 0,
  minStockAlert: 5,
  unit: 'packet',
  description: '',
};

export const ProductsPage: React.FC = () => {
  const { shop, firebaseUser, dataVersion, bumpDataVersion } = useAuth();
  const { showToast } = useToast();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'low'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductInput>(emptyForm);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [addingCat, setAddingCat] = useState(false);
  const [compressingImg, setCompressingImg] = useState(false);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    if (!shop || !firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const [prods, cats] = await Promise.all([
        fetchProducts(shop.id, firebaseUser.uid),
        fetchCategories(shop.id, firebaseUser.uid),
      ]);
      setProducts(prods);
      setCategories(cats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load products.');
    } finally {
      setLoading(false);
    }
  }, [shop, firebaseUser]);

  useEffect(() => {
    loadAll();
  }, [loadAll, dataVersion]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && (p.categoryName || 'General') !== categoryFilter) return false;
      if (stockFilter === 'low' && p.stockQty > p.minStockAlert) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, stockFilter]);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stockQty <= p.minStockAlert).length,
    [products]
  );

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      name: p.name,
      imageUrl: p.imageUrl || '',
      sku: p.sku || '',
      barcode: p.barcode || '',
      categoryId: p.categoryId || '',
      categoryName: p.categoryName || 'General',
      purchasePrice: p.purchasePrice,
      sellingPrice: p.sellingPrice,
      stockQty: p.stockQty,
      minStockAlert: p.minStockAlert,
      unit: p.unit,
      description: p.description || '',
    });
    setModalOpen(true);
  };

  const handleAddCategory = async () => {
    if (!shop || !firebaseUser || !newCategoryName.trim()) return;
    setAddingCat(true);
    try {
      const created = await createCategory(shop.id, firebaseUser.uid, newCategoryName);
      setCategories((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setForm((f) => ({ ...f, categoryId: created.id, categoryName: created.name }));
      setNewCategoryName('');
      showToast(`Category "${created.name}" added.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add category.', 'error');
    } finally {
      setAddingCat(false);
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingImg(true);
    try {
      const dataUrl = await compressImageToDataUrl(file, 220, 0.72);
      setForm((f) => ({ ...f, imageUrl: dataUrl }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to process image.', 'error');
    } finally {
      setCompressingImg(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !firebaseUser) return;
    if (!form.name.trim()) {
      showToast('Product name is required.', 'error');
      return;
    }
    if (form.purchasePrice < 0 || form.sellingPrice < 0 || form.minStockAlert < 0) {
      showToast('Prices and alert level cannot be negative.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        const { stockQty: _skip, ...editable } = form;
        await updateProduct(editing.id, editable);
        showToast(`Updated "${form.name.trim()}".`);
      } else {
        await createProduct(shop.id, firebaseUser.uid, form);
        showToast(`Added "${form.name.trim()}" to Products and Inventory.`);
      }
      setModalOpen(false);
      bumpDataVersion();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save product.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await archiveProduct(deleteTarget.id);
      showToast(`"${deleteTarget.name}" removed. Past bills remain intact.`);
      setDeleteTarget(null);
      setDetailProduct(null);
      bumpDataVersion();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete product.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const currency = shop?.currencySymbol || '₹';

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
        <div className="flex flex-col sm:flex-row flex-1 gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, SKU, barcode..."
              className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101218] text-sm focus:outline-none focus:ring-2 focus:ring-[#9a7412]/50 dark:focus:ring-[#d4af37]/50"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            <option value="all">All categories</option>
            <option value="General">General</option>
            {categories.map((c) => (
              <option key={c.id} value={c.name}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setStockFilter('all')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                stockFilter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              All ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setStockFilter('low')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                stockFilter === 'low' ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Low stock ({lowStockCount})
            </button>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[44px] px-4 rounded-xl btn-royal-gold text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Add Product
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#9a7412] dark:text-[#d4af37]" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="dm-card rounded-2xl p-10 text-center space-y-3">
          <Package className="w-10 h-10 mx-auto text-slate-400" />
          <p className="font-display font-semibold text-base">
            {products.length === 0 ? 'No products yet' : 'No matching products'}
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {products.length === 0
              ? 'Add your first product with purchase price, selling price, and opening stock.'
              : 'Try clearing your search or changing category filters.'}
          </p>
          {products.length === 0 && (
            <button
              type="button"
              onClick={openCreate}
              className="min-h-[44px] px-5 rounded-xl btn-royal-gold text-sm inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Add First Product
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {filtered.map((p) => {
            const isLow = p.stockQty <= p.minStockAlert;
            const margin = p.sellingPrice - p.purchasePrice;
            return (
              <div
                key={p.id}
                onClick={() => setDetailProduct(p)}
                className="cursor-pointer dm-card hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl p-4 flex flex-col gap-3 transition-colors"
              >
                <div className="flex gap-3">
                  {p.imageUrl ? (
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                      <Package className="w-6 h-6 text-slate-400" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display font-semibold text-sm truncate">{p.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {p.categoryName || 'General'} · {p.sku}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-1.5 font-mono-num">
                      Buy {formatINR(p.purchasePrice, currency)} · Sell{' '}
                      <strong className="text-[#8c6910] dark:text-[#f2dda0]">{formatINR(p.sellingPrice, currency)}</strong>
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs font-medium">
                    {isLow ? (
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span className="font-mono-num">Low: {p.stockQty} {p.unit}</span>
                      </span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400 font-mono-num">
                        In stock: {p.stockQty} {p.unit}
                      </span>
                    )}
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="text-slate-500 font-mono-num">
                      Margin {formatINR(margin, currency)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      aria-label={`Edit ${p.name}`}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
                      aria-label={`Delete ${p.name}`}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Product Detail Drawer/Modal */}
      {detailProduct && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="dm-card rounded-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {detailProduct.imageUrl ? (
                  <img
                    src={detailProduct.imageUrl}
                    alt={detailProduct.name}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                    <Package className="w-6 h-6 text-slate-400" />
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-base truncate">{detailProduct.name}</h2>
                  <p className="text-xs text-slate-500">
                    {detailProduct.categoryName || 'General'} · Added {formatDateShort(detailProduct.createdAtMs)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                aria-label="Close details"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm border-t border-b border-slate-100 dark:border-slate-800 py-3">
              <div>
                <p className="text-xs text-slate-500">Purchase price</p>
                <p className="font-semibold font-mono-num">{formatINR(detailProduct.purchasePrice, currency)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Selling price</p>
                <p className="font-semibold font-mono-num text-[#8c6910] dark:text-[#f2dda0]">
                  {formatINR(detailProduct.sellingPrice, currency)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Available stock</p>
                <p className="font-semibold font-mono-num">
                  {detailProduct.stockQty} {detailProduct.unit}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Low stock alert at</p>
                <p className="font-semibold font-mono-num">
                  {detailProduct.minStockAlert} {detailProduct.unit}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">SKU / Code</p>
                <p className="font-mono-num text-xs">{detailProduct.sku || '—'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Barcode</p>
                <p className="font-mono-num text-xs">{detailProduct.barcode || '—'}</p>
              </div>
            </div>

            {detailProduct.description && (
              <p className="text-sm text-slate-600 dark:text-slate-300">{detailProduct.description}</p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const p = detailProduct;
                  setDetailProduct(null);
                  openEdit(p);
                }}
                className="min-h-[44px] px-4 rounded-xl btn-royal-gold text-sm"
              >
                Edit Product
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(detailProduct)}
                className="min-h-[44px] px-4 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-sm font-semibold"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="dm-card rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto overscroll-contain p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">
                {editing ? 'Edit Product' : 'Add Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              {/* Image picker */}
              <div className="flex items-center gap-3">
                {form.imageUrl ? (
                  <img
                    src={form.imageUrl}
                    alt="Product preview"
                    className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                    <ImagePlus className="w-6 h-6 text-slate-400" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <label className="inline-flex min-h-[40px] px-3 items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                    <input type="file" accept="image/*" onChange={handleImagePick} className="sr-only" />
                    <span>{compressingImg ? 'Processing...' : form.imageUrl ? 'Change image' : 'Upload product image'}</span>
                  </label>
                  {form.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, imageUrl: '' }))}
                      className="ml-2 text-xs text-red-700 dark:text-red-400 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Product name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Biscuit"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Purchase price (₹) *</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={form.purchasePrice}
                    onChange={(e) => setForm({ ...form, purchasePrice: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Selling price (₹) *</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={form.sellingPrice}
                    onChange={(e) => setForm({ ...form, sellingPrice: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {editing ? 'Current stock' : 'Opening stock *'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={!!editing}
                    value={form.stockQty}
                    onChange={(e) => setForm({ ...form, stockQty: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Min alert qty</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.minStockAlert}
                    onChange={(e) => setForm({ ...form, minStockAlert: Number(e.target.value) })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Unit</label>
                  <select
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value as ProductUnit })}
                    className="w-full min-h-[44px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </div>
              {editing && (
                <p className="text-[11px] text-slate-500">
                  To change stock quantity, use the Inventory screen so every movement is logged.
                </p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">SKU / Code</label>
                  <input
                    type="text"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    placeholder="Auto if blank"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Barcode (optional)</label>
                  <input
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Category</label>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={form.categoryName}
                    onChange={(e) => {
                      const cat = categories.find((c) => c.name === e.target.value);
                      setForm({ ...form, categoryId: cat?.id || '', categoryName: e.target.value });
                    }}
                    className="flex-1 min-w-[140px] min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    <option value="General">General</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="New category"
                    className="w-32 min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddCategory}
                    disabled={addingCat || !newCategoryName.trim()}
                    className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold disabled:opacity-50"
                  >
                    {addingCat ? '...' : 'Add'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Description (optional)</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || compressingImg}
                  className="min-h-[44px] px-5 rounded-xl btn-royal-gold text-sm flex items-center gap-2 disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editing ? 'Save Changes' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={`Delete "${deleteTarget?.name}"?`}
        description="This removes the product from your active catalog. Existing bills and stock movement logs will be preserved."
        confirmLabel="Delete Product"
        tone="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
