import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  AppSettings,
  Bill,
  BillItem,
  BillPaymentStatus,
  Category,
  Customer,
  Expense,
  Payment,
  PaymentMethod,
  Product,
  ProductUnit,
  Purchase,
  PurchaseItem,
  Shop,
  StockMovement,
  StockMovementType,
  Supplier,
} from '../types/models';
import { makeId, roundMoney } from '../utils/format';

export const OWNER_PAGE_SIZE = 500;
const MAX_OWNER_PAGES = 20; // Safety cap: max 10,000 docs per collection read

export interface PaginatedResult<T> {
  items: T[];
  lastDoc: QueryDocumentSnapshot | null;
  hasMore: boolean;
}

/**
 * Fetches a single cursor-paginated page scoped strictly by ownerUid (matches Firestore security rule).
 * Uses documentId() cursor ordering so no extra composite index is required beyond single-field ownerUid.
 */
export async function fetchOwnerPage<T extends { shopId: string }>(
  colName: string,
  shopId: string,
  ownerUid: string,
  options: { pageSize?: number; cursor?: QueryDocumentSnapshot | null } = {}
): Promise<PaginatedResult<T>> {
  const safePageSize = Math.min(500, Math.max(1, options.pageSize ?? OWNER_PAGE_SIZE));
  try {
    const constraints = [
      where('ownerUid', '==', ownerUid),
      orderBy(documentId(), 'asc'),
      ...(options.cursor ? [startAfter(options.cursor)] : []),
      limit(safePageSize),
    ];
    const q = query(collection(db, colName), ...constraints);
    const snap = await getDocs(q);
    return {
      items: snap.docs
        .map((d) => d.data() as T)
        .filter((item) => item.shopId === shopId),
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.size >= safePageSize,
    };
  } catch (err) {
    if (!isMissingIndexError(err)) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
    // Single-field fallback if (ownerUid, __name__) index is unavailable on an older DB
    if (options.cursor) {
      return { items: [], lastDoc: null, hasMore: false };
    }
    try {
      const qFallback = query(
        collection(db, colName),
        where('ownerUid', '==', ownerUid),
        limit(safePageSize)
      );
      const snap = await getDocs(qFallback);
      return {
        items: snap.docs
          .map((d) => d.data() as T)
          .filter((item) => item.shopId === shopId),
        lastDoc: null,
        hasMore: snap.size >= safePageSize,
      };
    } catch (fallbackErr) {
      handleFirestoreError(fallbackErr, OperationType.LIST, colName);
    }
  }
}

async function fetchByOwnerBounded<T extends { shopId: string }>(
  colName: string,
  shopId: string,
  ownerUid: string,
  maxPages = MAX_OWNER_PAGES
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  let cursor: QueryDocumentSnapshot | null = null;
  let pages = 0;
  let hasMore = true;

  while (hasMore && pages < maxPages) {
    const page: PaginatedResult<T> = await fetchOwnerPage<T>(colName, shopId, ownerUid, {
      pageSize: OWNER_PAGE_SIZE,
      cursor,
    });
    rows.push(...page.items);
    pages += 1;
    hasMore = page.hasMore && Boolean(page.lastDoc);
    cursor = page.lastDoc;
  }

  return { rows, truncated: hasMore };
}

// Helper: bounded cursor-paginated query strictly by ownerUid and filtered by shopId
async function fetchByOwner<T extends { shopId: string }>(
  colName: string,
  shopId: string,
  ownerUid: string
): Promise<T[]> {
  const { rows } = await fetchByOwnerBounded<T>(colName, shopId, ownerUid);
  return rows;
}

const ANALYTICS_QUERY_LIMIT = 5000;

function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = typeof rec.code === 'string' ? rec.code : '';
  const msg = typeof rec.message === 'string' ? rec.message.toLowerCase() : '';
  return code === 'failed-precondition' || msg.includes('requires an index');
}

async function fetchByOwnerAndDateRange<T extends { shopId: string; createdAtMs: number }>(
  colName: string,
  shopId: string,
  ownerUid: string,
  startMs: number,
  endMs: number
): Promise<{ rows: T[]; truncated: boolean; usedFallback: boolean }> {
  try {
    const q = query(
      collection(db, colName),
      where('ownerUid', '==', ownerUid),
      where('createdAtMs', '>=', startMs),
      where('createdAtMs', '<=', endMs),
      orderBy('createdAtMs', 'asc'),
      limit(ANALYTICS_QUERY_LIMIT)
    );
    const snap = await getDocs(q);
    return {
      rows: snap.docs
        .map((d) => d.data() as T)
        .filter((item) => item.shopId === shopId),
      truncated: snap.size >= ANALYTICS_QUERY_LIMIT,
      usedFallback: false,
    };
  } catch (err) {
    if (!isMissingIndexError(err)) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
    console.warn(`Composite index unavailable for ${colName} date-range query; filtering bounded owner records in range.`);
    const { rows: allOwned, truncated } = await fetchByOwnerBounded<T>(colName, shopId, ownerUid);
    const filtered = allOwned
      .filter((item) => item.createdAtMs >= startMs && item.createdAtMs <= endMs)
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
    return {
      rows: filtered,
      truncated,
      usedFallback: true,
    };
  }
}

export interface AnalyticsRangeResult {
  bills: Bill[];
  billItems: BillItem[];
  payments: Payment[];
  expenses: Expense[];
  purchases: Purchase[];
  truncated: boolean;
  usedIndexFallback: boolean;
}

export async function fetchAnalyticsRangeData(
  shopId: string,
  ownerUid: string,
  startMs: number,
  endMs: number
): Promise<AnalyticsRangeResult> {
  const safeStart = Math.min(startMs, endMs);
  const safeEnd = Math.max(startMs, endMs);
  const [billsRes, billItemsRes, paymentsRes, expensesRes, purchasesRes] = await Promise.all([
    fetchByOwnerAndDateRange<Bill>('bills', shopId, ownerUid, safeStart, safeEnd),
    fetchByOwnerAndDateRange<BillItem>('bill_items', shopId, ownerUid, safeStart, safeEnd),
    fetchByOwnerAndDateRange<Payment>('payments', shopId, ownerUid, safeStart, safeEnd),
    fetchByOwnerAndDateRange<Expense>('expenses', shopId, ownerUid, safeStart, safeEnd),
    fetchByOwnerAndDateRange<Purchase>('purchases', shopId, ownerUid, safeStart, safeEnd),
  ]);

  return {
    bills: billsRes.rows,
    billItems: billItemsRes.rows,
    payments: paymentsRes.rows,
    expenses: expensesRes.rows,
    purchases: purchasesRes.rows,
    truncated:
      billsRes.truncated ||
      billItemsRes.truncated ||
      paymentsRes.truncated ||
      expensesRes.truncated ||
      purchasesRes.truncated,
    usedIndexFallback:
      billsRes.usedFallback ||
      billItemsRes.usedFallback ||
      paymentsRes.usedFallback ||
      expensesRes.usedFallback ||
      purchasesRes.usedFallback,
  };
}

export async function fetchAllShopCollections(shopId: string, ownerUid: string) {
  const [
    products,
    categories,
    stockMovements,
    customers,
    suppliers,
    bills,
    billItems,
    payments,
    purchases,
    purchaseItems,
    expenses,
  ] = await Promise.all([
    fetchByOwner<Product>('products', shopId, ownerUid),
    fetchByOwner<Category>('categories', shopId, ownerUid),
    fetchByOwner<StockMovement>('stock_movements', shopId, ownerUid),
    fetchByOwner<Customer>('customers', shopId, ownerUid),
    fetchByOwner<Supplier>('suppliers', shopId, ownerUid),
    fetchByOwner<Bill>('bills', shopId, ownerUid),
    fetchByOwner<BillItem>('bill_items', shopId, ownerUid),
    fetchByOwner<Payment>('payments', shopId, ownerUid),
    fetchByOwner<Purchase>('purchases', shopId, ownerUid),
    fetchByOwner<PurchaseItem>('purchase_items', shopId, ownerUid),
    fetchByOwner<Expense>('expenses', shopId, ownerUid),
  ]);

  return {
    products: products.sort((a, b) => a.name.localeCompare(b.name)),
    categories: categories.sort((a, b) => a.name.localeCompare(b.name)),
    stockMovements: stockMovements.sort((a, b) => b.createdAtMs - a.createdAtMs),
    customers: customers.sort((a, b) => a.name.localeCompare(b.name)),
    suppliers: suppliers.sort((a, b) => a.name.localeCompare(b.name)),
    bills: bills.sort((a, b) => b.createdAtMs - a.createdAtMs),
    billItems: billItems.sort((a, b) => b.createdAtMs - a.createdAtMs),
    payments: payments.sort((a, b) => b.createdAtMs - a.createdAtMs),
    purchases: purchases.sort((a, b) => b.createdAtMs - a.createdAtMs),
    purchaseItems: purchaseItems.sort((a, b) => b.createdAtMs - a.createdAtMs),
    expenses: expenses.sort((a, b) => b.createdAtMs - a.createdAtMs),
  };
}

// ── Categories ──────────────────────────────────────────────────────────────
export async function fetchCategories(shopId: string, ownerUid: string): Promise<Category[]> {
  const list = await fetchByOwner<Category>('categories', shopId, ownerUid);
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createCategory(shopId: string, ownerUid: string, name: string): Promise<Category> {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new Error('Category name is required.');
  const id = makeId('cat');
  const now = Date.now();
  const cat: Category = { id, shopId, ownerUid, name: clean, createdAtMs: now, updatedAtMs: now };
  try {
    await setDoc(doc(db, 'categories', id), cat);
    return cat;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `categories/${id}`);
  }
}

// ── Products ────────────────────────────────────────────────────────────────
export interface ProductInput {
  name: string;
  imageUrl: string;
  sku: string;
  barcode: string;
  categoryId: string;
  categoryName: string;
  purchasePrice: number;
  sellingPrice: number;
  stockQty: number;
  minStockAlert: number;
  unit: ProductUnit;
  description: string;
}

export async function fetchProducts(shopId: string, ownerUid: string, includeArchived = false): Promise<Product[]> {
  const list = await fetchByOwner<Product>('products', shopId, ownerUid);
  return list
    .filter((p) => includeArchived || !p.isArchived)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createProduct(shopId: string, ownerUid: string, input: ProductInput): Promise<Product> {
  const name = input.name.trim().slice(0, 160);
  if (!name) throw new Error('Product name is required.');
  const purchasePrice = roundMoney(Math.max(0, Number(input.purchasePrice) || 0));
  const sellingPrice = roundMoney(Math.max(0, Number(input.sellingPrice) || 0));
  const stockQty = Number(input.stockQty) || 0;
  const minStockAlert = Math.max(0, Number(input.minStockAlert) || 0);
  const now = Date.now();
  const id = makeId('prod');

  const product: Product = {
    id,
    shopId,
    ownerUid,
    name,
    imageUrl: (input.imageUrl || '').slice(0, 80000),
    sku: (input.sku.trim() || `SKU-${String(now).slice(-6)}`).slice(0, 64),
    barcode: input.barcode.trim().slice(0, 64),
    categoryId: input.categoryId.trim().slice(0, 128),
    categoryName: (input.categoryName.trim() || 'General').slice(0, 80),
    purchasePrice,
    sellingPrice,
    stockQty,
    minStockAlert,
    unit: input.unit,
    description: input.description.trim().slice(0, 500),
    isArchived: false,
    createdAtMs: now,
    updatedAtMs: now,
  };

  try {
    await runTransaction(db, async (tx) => {
      tx.set(doc(db, 'products', id), product);
      if (stockQty !== 0) {
        const movId = makeId('mov');
        const mov: StockMovement = {
          id: movId,
          shopId,
          ownerUid,
          productId: id,
          productName: name,
          type: 'opening',
          quantityDelta: stockQty,
          previousStock: 0,
          newStock: stockQty,
          reason: 'Opening stock on product creation',
          referenceId: id,
          createdAtMs: now,
          updatedAtMs: now,
        };
        tx.set(doc(db, 'stock_movements', movId), mov);
      }
    });
    return product;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `products/${id}`);
  }
}

export async function updateProduct(
  productId: string,
  patch: Omit<ProductInput, 'stockQty'>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'products', productId), {
      name: patch.name.trim().slice(0, 160),
      imageUrl: (patch.imageUrl || '').slice(0, 80000),
      sku: patch.sku.trim().slice(0, 64),
      barcode: patch.barcode.trim().slice(0, 64),
      categoryId: patch.categoryId.trim().slice(0, 128),
      categoryName: (patch.categoryName.trim() || 'General').slice(0, 80),
      purchasePrice: roundMoney(Math.max(0, Number(patch.purchasePrice) || 0)),
      sellingPrice: roundMoney(Math.max(0, Number(patch.sellingPrice) || 0)),
      minStockAlert: Math.max(0, Number(patch.minStockAlert) || 0),
      unit: patch.unit,
      description: patch.description.trim().slice(0, 500),
      updatedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function archiveProduct(productId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'products', productId), {
      isArchived: true,
      updatedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${productId}`);
  }
}

// ── Stock Movements ─────────────────────────────────────────────────────────
export async function fetchStockMovements(shopId: string, ownerUid: string): Promise<StockMovement[]> {
  const list = await fetchByOwner<StockMovement>('stock_movements', shopId, ownerUid);
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function adjustStockTransaction(params: {
  shopId: string;
  ownerUid: string;
  productId: string;
  type: StockMovementType;
  quantity: number;
  reason: string;
  allowNegativeOverride: boolean;
}): Promise<number> {
  const qty = Number(params.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('Quantity must be greater than zero.');
  }
  const cleanReason = params.reason.trim().slice(0, 300);
  if (!cleanReason) {
    throw new Error('Please enter a reason for this stock movement.');
  }

  const isAddition =
    params.type === 'purchase' ||
    params.type === 'manual_add' ||
    params.type === 'return_in' ||
    params.type === 'opening';
  const delta = isAddition ? qty : -qty;

  try {
    return await runTransaction(db, async (tx) => {
      const productRef = doc(db, 'products', params.productId);
      const snap = await tx.get(productRef);
      if (!snap.exists()) throw new Error('Product not found.');
      const product = snap.data() as Product;
      if (product.ownerUid !== params.ownerUid || product.shopId !== params.shopId) {
        throw new Error('Access denied for this product.');
      }

      const prevStock = product.stockQty;
      const nextStock = Math.round((prevStock + delta) * 1000) / 1000;
      if (nextStock < 0 && !params.allowNegativeOverride) {
        throw new Error(
          `Insufficient stock for ${product.name}. Available: ${prevStock} ${product.unit}, requested deduction: ${qty}.`
        );
      }

      const now = Date.now();
      const movId = makeId('mov');
      const mov: StockMovement = {
        id: movId,
        shopId: params.shopId,
        ownerUid: params.ownerUid,
        productId: product.id,
        productName: product.name,
        type: params.type,
        quantityDelta: delta,
        previousStock: prevStock,
        newStock: nextStock,
        reason: cleanReason,
        referenceId: 'manual_adjustment',
        createdAtMs: now,
        updatedAtMs: now,
      };

      tx.update(productRef, { stockQty: nextStock, updatedAtMs: now });
      tx.set(doc(db, 'stock_movements', movId), mov);
      return nextStock;
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Insufficient stock')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `products/${params.productId}`);
  }
}

// ── Customers ───────────────────────────────────────────────────────────────
export async function fetchCustomers(shopId: string, ownerUid: string, includeArchived = false): Promise<Customer[]> {
  const list = await fetchByOwner<Customer>('customers', shopId, ownerUid);
  return list
    .filter((c) => includeArchived || !c.isArchived)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createCustomer(
  shopId: string,
  ownerUid: string,
  input: { name: string; phone: string; address: string; notes: string }
): Promise<Customer> {
  const name = input.name.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 20);
  if (!name) throw new Error('Customer name is required.');
  if (!/^[0-9]{10}$/.test(phone)) throw new Error('Please enter a valid 10-digit mobile number.');

  const now = Date.now();
  const id = makeId('cust');
  const customer: Customer = {
    id,
    shopId,
    ownerUid,
    name,
    phone,
    address: input.address.trim().slice(0, 300),
    notes: input.notes.trim().slice(0, 400),
    totalPurchases: 0,
    totalPayments: 0,
    outstandingUdhaar: 0,
    isArchived: false,
    createdAtMs: now,
    updatedAtMs: now,
  };
  try {
    await setDoc(doc(db, 'customers', id), customer);
    return customer;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `customers/${id}`);
  }
}

export async function updateCustomer(
  customerId: string,
  input: { name: string; phone: string; address: string; notes: string }
): Promise<void> {
  const name = input.name.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 20);
  if (!name) throw new Error('Customer name is required.');
  if (!/^[0-9]{10}$/.test(phone)) throw new Error('Please enter a valid 10-digit mobile number.');
  try {
    await updateDoc(doc(db, 'customers', customerId), {
      name,
      phone,
      address: input.address.trim().slice(0, 300),
      notes: input.notes.trim().slice(0, 400),
      updatedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customers/${customerId}`);
  }
}

export async function archiveCustomer(customerId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'customers', customerId), {
      isArchived: true,
      updatedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `customers/${customerId}`);
  }
}

// ── Suppliers ───────────────────────────────────────────────────────────────
export async function fetchSuppliers(shopId: string, ownerUid: string): Promise<Supplier[]> {
  const list = await fetchByOwner<Supplier>('suppliers', shopId, ownerUid);
  return list.filter((s) => !s.isArchived).sort((a, b) => a.name.localeCompare(b.name));
}

export async function createSupplier(
  shopId: string,
  ownerUid: string,
  input: { name: string; phone: string; address: string; notes: string }
): Promise<Supplier> {
  const name = input.name.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 20);
  if (!name) throw new Error('Supplier name is required.');
  if (!/^[0-9]{10}$/.test(phone)) throw new Error('Please enter a valid 10-digit mobile number.');

  const now = Date.now();
  const id = makeId('supp');
  const supplier: Supplier = {
    id,
    shopId,
    ownerUid,
    name,
    phone,
    address: input.address.trim().slice(0, 300),
    notes: input.notes.trim().slice(0, 400),
    totalPurchases: 0,
    totalPaid: 0,
    remainingBalance: 0,
    isArchived: false,
    createdAtMs: now,
    updatedAtMs: now,
  };
  try {
    await setDoc(doc(db, 'suppliers', id), supplier);
    return supplier;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `suppliers/${id}`);
  }
}

export async function updateSupplier(
  supplierId: string,
  input: { name: string; phone: string; address: string; notes: string }
): Promise<void> {
  const name = input.name.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 20);
  if (!name) throw new Error('Supplier name is required.');
  if (!/^[0-9]{10}$/.test(phone)) throw new Error('Please enter a valid 10-digit mobile number.');
  try {
    await updateDoc(doc(db, 'suppliers', supplierId), {
      name,
      phone,
      address: input.address.trim().slice(0, 300),
      notes: input.notes.trim().slice(0, 400),
      updatedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `suppliers/${supplierId}`);
  }
}

export async function archiveSupplier(supplierId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'suppliers', supplierId), {
      isArchived: true,
      updatedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `suppliers/${supplierId}`);
  }
}

// ── Bills & Billing Items ───────────────────────────────────────────────────
export async function fetchBills(shopId: string, ownerUid: string): Promise<Bill[]> {
  const list = await fetchByOwner<Bill>('bills', shopId, ownerUid);
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function fetchBillItems(shopId: string, ownerUid: string): Promise<BillItem[]> {
  const list = await fetchByOwner<BillItem>('bill_items', shopId, ownerUid);
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function fetchPayments(shopId: string, ownerUid: string): Promise<Payment[]> {
  const list = await fetchByOwner<Payment>('payments', shopId, ownerUid);
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function fetchPurchases(shopId: string, ownerUid: string): Promise<Purchase[]> {
  const list = await fetchByOwner<Purchase>('purchases', shopId, ownerUid);
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function fetchPurchaseItems(shopId: string, ownerUid: string): Promise<PurchaseItem[]> {
  const list = await fetchByOwner<PurchaseItem>('purchase_items', shopId, ownerUid);
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export interface CartLineInput {
  productId: string;
  quantity: number;
  sellingPrice: number;
  discount: number;
}

export async function createBillTransaction(input: {
  clientRequestId: string;
  shopId: string;
  ownerUid: string;
  customerId: string;
  items: CartLineInput[];
  billDiscount: number;
  taxPercent: number;
  amountPaid: number;
  paymentMethod: PaymentMethod;
  notes: string;
  allowNegativeOverride: boolean;
}): Promise<{ bill: Bill; billItems: BillItem[] }> {
  if (!input.items.length) throw new Error('Add at least one product to the bill.');

  try {
    return await runTransaction(db, async (tx) => {
      const billRef = doc(db, 'bills', input.clientRequestId);
      const existingSnap = await tx.get(billRef);
      if (existingSnap.exists()) {
        return { bill: existingSnap.data() as Bill, billItems: [] };
      }

      const shopRef = doc(db, 'shops', input.shopId);
      const settingsRef = doc(db, 'app_settings', input.shopId);
      const customerRef = doc(db, 'customers', input.customerId);

      const [shopSnap, settingsSnap, customerSnap] = await Promise.all([
        tx.get(shopRef),
        tx.get(settingsRef),
        tx.get(customerRef),
      ]);

      if (!shopSnap.exists()) throw new Error('Shop record not found.');
      if (!customerSnap.exists()) throw new Error('Please select a valid customer.');

      const shop = shopSnap.data() as Shop;
      const settings = settingsSnap.exists() ? (settingsSnap.data() as AppSettings) : null;
      const customer = customerSnap.data() as Customer;

      const productRefs = input.items.map((l) => doc(db, 'products', l.productId));
      const productSnaps = await Promise.all(productRefs.map((ref) => tx.get(ref)));

      const now = Date.now();
      const nextSeq = (shop.lastBillSequence || 0) + 1;
      const billNumber = `${shop.billPrefix || 'DM'}-${String(nextSeq).padStart(4, '0')}`;

      let subtotal = 0;
      const prepared: Array<{
        item: BillItem;
        productRef: ReturnType<typeof doc>;
        prevStock: number;
        nextStock: number;
        qty: number;
      }> = [];

      for (let idx = 0; idx < input.items.length; idx++) {
        const line = input.items[idx];
        const pSnap = productSnaps[idx];
        if (!pSnap.exists()) throw new Error('One of the selected products no longer exists.');
        const product = pSnap.data() as Product;

        const qty = Number(line.quantity);
        if (!Number.isFinite(qty) || qty <= 0) {
          throw new Error(`Quantity for ${product.name} must be greater than zero.`);
        }
        const nextStock = Math.round((product.stockQty - qty) * 1000) / 1000;
        const allowNeg = Boolean(settings?.allowNegativeStock || input.allowNegativeOverride);
        if (nextStock < 0 && !allowNeg) {
          throw new Error(`Insufficient stock for ${product.name}. Available: ${product.stockQty} ${product.unit}.`);
        }

        const sellingPrice = roundMoney(Math.max(0, Number(line.sellingPrice)));
        const lineDiscount = roundMoney(Math.max(0, Number(line.discount) || 0));
        const lineTotal = roundMoney(Math.max(0, qty * sellingPrice - lineDiscount));
        subtotal = roundMoney(subtotal + lineTotal);

        const billItem: BillItem = {
          id: `${input.clientRequestId}_${idx}`,
          shopId: input.shopId,
          ownerUid: input.ownerUid,
          billId: input.clientRequestId,
          billNumber,
          productId: product.id,
          productName: product.name,
          unit: product.unit,
          quantity: qty,
          purchasePriceSnapshot: product.purchasePrice,
          sellingPrice,
          discount: lineDiscount,
          lineTotal,
          createdAtMs: now,
          updatedAtMs: now,
        };

        prepared.push({
          item: billItem,
          productRef: productRefs[idx],
          prevStock: product.stockQty,
          nextStock,
          qty,
        });
      }

      const discountAmount = roundMoney(Math.max(0, Math.min(subtotal, Number(input.billDiscount) || 0)));
      const taxable = roundMoney(subtotal - discountAmount);
      const safeTaxPct = shop.gstEnabled ? Math.min(28, Math.max(0, Number(input.taxPercent) || 0)) : 0;
      const taxAmount = shop.gstEnabled ? roundMoney((taxable * safeTaxPct) / 100) : 0;
      const grandTotal = roundMoney(taxable + taxAmount);
      const amountPaid = roundMoney(Math.max(0, Number(input.amountPaid) || 0));

      if (amountPaid > grandTotal) {
        throw new Error(`Amount paid (${amountPaid}) cannot exceed grand total (${grandTotal}).`);
      }

      const remainingBalance = roundMoney(grandTotal - amountPaid);
      const paymentStatus: BillPaymentStatus =
        remainingBalance === 0 ? 'paid' : amountPaid > 0 ? 'partial' : 'unpaid';

      const bill: Bill = {
        id: input.clientRequestId,
        shopId: input.shopId,
        ownerUid: input.ownerUid,
        billNumber,
        clientRequestId: input.clientRequestId,
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        subtotal,
        discountAmount,
        taxPercent: safeTaxPct,
        taxAmount,
        grandTotal,
        amountPaid,
        remainingBalance,
        paymentStatus,
        paymentMethod: input.paymentMethod,
        notes: input.notes.trim().slice(0, 400),
        createdAtMs: now,
        updatedAtMs: now,
      };

      // Writes after all reads
      tx.update(shopRef, { lastBillSequence: nextSeq, updatedAtMs: now });
      tx.set(billRef, bill);

      for (const p of prepared) {
        tx.set(doc(db, 'bill_items', p.item.id), p.item);
        tx.update(p.productRef, { stockQty: p.nextStock, updatedAtMs: now });
        const movId = `mov_${input.clientRequestId}_${p.item.productId}`;
        const mov: StockMovement = {
          id: movId,
          shopId: input.shopId,
          ownerUid: input.ownerUid,
          productId: p.item.productId,
          productName: p.item.productName,
          type: 'sale',
          quantityDelta: -p.qty,
          previousStock: p.prevStock,
          newStock: p.nextStock,
          reason: `Sold on Bill #${billNumber}`,
          referenceId: bill.id,
          createdAtMs: now,
          updatedAtMs: now,
        };
        tx.set(doc(db, 'stock_movements', movId), mov);
      }

      tx.update(customerRef, {
        totalPurchases: roundMoney((customer.totalPurchases || 0) + grandTotal),
        totalPayments: roundMoney((customer.totalPayments || 0) + amountPaid),
        outstandingUdhaar: roundMoney((customer.outstandingUdhaar || 0) + remainingBalance),
        updatedAtMs: now,
      });

      if (amountPaid > 0) {
        const payId = `pay_${input.clientRequestId}`;
        const pay: Payment = {
          id: payId,
          shopId: input.shopId,
          ownerUid: input.ownerUid,
          direction: 'received',
          partyType: 'customer',
          partyId: customer.id,
          partyName: customer.name,
          relatedBillId: bill.id,
          relatedBillNumber: billNumber,
          method: input.paymentMethod,
          amount: amountPaid,
          transactionRef: '',
          notes: `Bill #${billNumber} payment`,
          clientRequestId: payId,
          createdAtMs: now,
          updatedAtMs: now,
        };
        tx.set(doc(db, 'payments', payId), pay);
      }

      return { bill, billItems: prepared.map((p) => p.item) };
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Insufficient stock') ||
        err.message.includes('cannot exceed') ||
        err.message.includes('Quantity'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `bills/${input.clientRequestId}`);
  }
}

export async function recordBillPaymentTransaction(params: {
  clientRequestId: string;
  shopId: string;
  ownerUid: string;
  billId: string;
  amount: number;
  method: PaymentMethod;
  transactionRef: string;
  notes: string;
}): Promise<void> {
  const payAmount = roundMoney(Number(params.amount));
  if (!Number.isFinite(payAmount) || payAmount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  try {
    await runTransaction(db, async (tx) => {
      const payRef = doc(db, 'payments', params.clientRequestId);
      const existingPay = await tx.get(payRef);
      if (existingPay.exists()) return;

      const billRef = doc(db, 'bills', params.billId);
      const billSnap = await tx.get(billRef);
      if (!billSnap.exists()) throw new Error('Bill not found.');
      const bill = billSnap.data() as Bill;

      if (payAmount > bill.remainingBalance) {
        throw new Error(`Payment (${payAmount}) exceeds pending balance (${bill.remainingBalance}).`);
      }

      const customerRef = doc(db, 'customers', bill.customerId);
      const custSnap = await tx.get(customerRef);
      if (!custSnap.exists()) throw new Error('Customer record not found.');
      const customer = custSnap.data() as Customer;

      const now = Date.now();
      const nextPaid = roundMoney(bill.amountPaid + payAmount);
      const nextRemaining = roundMoney(Math.max(0, bill.grandTotal - nextPaid));
      const nextStatus: BillPaymentStatus = nextRemaining === 0 ? 'paid' : 'partial';

      tx.update(billRef, {
        amountPaid: nextPaid,
        remainingBalance: nextRemaining,
        paymentStatus: nextStatus,
        updatedAtMs: now,
      });

      tx.update(customerRef, {
        totalPayments: roundMoney((customer.totalPayments || 0) + payAmount),
        outstandingUdhaar: roundMoney(Math.max(0, (customer.outstandingUdhaar || 0) - payAmount)),
        updatedAtMs: now,
      });

      const payment: Payment = {
        id: params.clientRequestId,
        shopId: params.shopId,
        ownerUid: params.ownerUid,
        direction: 'received',
        partyType: 'customer',
        partyId: customer.id,
        partyName: customer.name,
        relatedBillId: bill.id,
        relatedBillNumber: bill.billNumber,
        method: params.method,
        amount: payAmount,
        transactionRef: params.transactionRef.trim().slice(0, 100),
        notes: (params.notes.trim() || `Udhaar collection for #${bill.billNumber}`).slice(0, 300),
        clientRequestId: params.clientRequestId,
        createdAtMs: now,
        updatedAtMs: now,
      };
      tx.set(payRef, payment);
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('exceeds pending')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `payments/${params.clientRequestId}`);
  }
}

// ── Supplier Purchases & Outgoing Payments ──────────────────────────────────
export async function createPurchaseTransaction(params: {
  clientRequestId: string;
  shopId: string;
  ownerUid: string;
  supplierId: string;
  items: Array<{ productId: string; quantity: number; unitCost: number }>;
  amountPaid: number;
  method: PaymentMethod;
  notes: string;
}): Promise<Purchase> {
  if (!params.items.length) throw new Error('Add at least one product to the purchase entry.');

  try {
    return await runTransaction(db, async (tx) => {
      const purchRef = doc(db, 'purchases', params.clientRequestId);
      const existingSnap = await tx.get(purchRef);
      if (existingSnap.exists()) return existingSnap.data() as Purchase;

      const shopRef = doc(db, 'shops', params.shopId);
      const supplierRef = doc(db, 'suppliers', params.supplierId);
      const [shopSnap, suppSnap] = await Promise.all([tx.get(shopRef), tx.get(supplierRef)]);
      if (!shopSnap.exists()) throw new Error('Shop record not found.');
      if (!suppSnap.exists()) throw new Error('Supplier record not found.');

      const shop = shopSnap.data() as Shop;
      const supplier = suppSnap.data() as Supplier;
      const productRefs = params.items.map((l) => doc(db, 'products', l.productId));
      const productSnaps = await Promise.all(productRefs.map((ref) => tx.get(ref)));

      const now = Date.now();
      const nextSeq = (shop.lastPurchaseSequence || 0) + 1;
      const purchaseNumber = `PO-${String(nextSeq).padStart(4, '0')}`;

      let totalAmount = 0;
      const prepared: Array<{
        item: PurchaseItem;
        productRef: ReturnType<typeof doc>;
        prevStock: number;
        nextStock: number;
        unitCost: number;
        qty: number;
      }> = [];

      for (let i = 0; i < params.items.length; i++) {
        const line = params.items[i];
        const pSnap = productSnaps[i];
        if (!pSnap.exists()) throw new Error('Selected product does not exist.');
        const product = pSnap.data() as Product;
        const qty = Number(line.quantity);
        const unitCost = roundMoney(Math.max(0, Number(line.unitCost)));
        if (!Number.isFinite(qty) || qty <= 0) {
          throw new Error(`Purchase quantity for ${product.name} must be positive.`);
        }
        const lineTotal = roundMoney(qty * unitCost);
        totalAmount = roundMoney(totalAmount + lineTotal);

        prepared.push({
          item: {
            id: `${params.clientRequestId}_${i}`,
            shopId: params.shopId,
            ownerUid: params.ownerUid,
            purchaseId: params.clientRequestId,
            productId: product.id,
            productName: product.name,
            quantity: qty,
            unitCost,
            lineTotal,
            createdAtMs: now,
            updatedAtMs: now,
          },
          productRef: productRefs[i],
          prevStock: product.stockQty,
          nextStock: Math.round((product.stockQty + qty) * 1000) / 1000,
          unitCost,
          qty,
        });
      }

      const amountPaid = roundMoney(Math.max(0, Number(params.amountPaid) || 0));
      if (amountPaid > totalAmount) {
        throw new Error(`Amount paid (${amountPaid}) cannot exceed purchase total (${totalAmount}).`);
      }
      const remainingBalance = roundMoney(totalAmount - amountPaid);
      const paymentStatus: BillPaymentStatus =
        remainingBalance === 0 ? 'paid' : amountPaid > 0 ? 'partial' : 'unpaid';

      const purchase: Purchase = {
        id: params.clientRequestId,
        shopId: params.shopId,
        ownerUid: params.ownerUid,
        purchaseNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        totalAmount,
        amountPaid,
        remainingBalance,
        paymentStatus,
        notes: params.notes.trim().slice(0, 400),
        createdAtMs: now,
        updatedAtMs: now,
      };

      tx.update(shopRef, { lastPurchaseSequence: nextSeq, updatedAtMs: now });
      tx.set(purchRef, purchase);

      for (const p of prepared) {
        tx.set(doc(db, 'purchase_items', p.item.id), p.item);
        tx.update(p.productRef, {
          stockQty: p.nextStock,
          ...(p.unitCost > 0 ? { purchasePrice: p.unitCost } : {}),
          updatedAtMs: now,
        });
        const movId = `mov_${params.clientRequestId}_${p.item.productId}`;
        const mov: StockMovement = {
          id: movId,
          shopId: params.shopId,
          ownerUid: params.ownerUid,
          productId: p.item.productId,
          productName: p.item.productName,
          type: 'purchase',
          quantityDelta: p.qty,
          previousStock: p.prevStock,
          newStock: p.nextStock,
          reason: `Purchased on ${purchaseNumber} from ${supplier.name}`,
          referenceId: purchase.id,
          createdAtMs: now,
          updatedAtMs: now,
        };
        tx.set(doc(db, 'stock_movements', movId), mov);
      }

      tx.update(supplierRef, {
        totalPurchases: roundMoney((supplier.totalPurchases || 0) + totalAmount),
        totalPaid: roundMoney((supplier.totalPaid || 0) + amountPaid),
        remainingBalance: roundMoney((supplier.remainingBalance || 0) + remainingBalance),
        updatedAtMs: now,
      });

      if (amountPaid > 0) {
        const payId = `pay_${params.clientRequestId}`;
        const pay: Payment = {
          id: payId,
          shopId: params.shopId,
          ownerUid: params.ownerUid,
          direction: 'outgoing',
          partyType: 'supplier',
          partyId: supplier.id,
          partyName: supplier.name,
          relatedPurchaseId: purchase.id,
          method: params.method,
          amount: amountPaid,
          transactionRef: '',
          notes: `Purchase ${purchaseNumber} payment`,
          clientRequestId: payId,
          createdAtMs: now,
          updatedAtMs: now,
        };
        tx.set(doc(db, 'payments', payId), pay);
      }

      return purchase;
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('cannot exceed')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `purchases/${params.clientRequestId}`);
  }
}

export async function recordSupplierPaymentTransaction(params: {
  clientRequestId: string;
  shopId: string;
  ownerUid: string;
  supplierId: string;
  purchaseId?: string;
  amount: number;
  method: PaymentMethod;
  transactionRef: string;
  notes: string;
}): Promise<void> {
  const payAmount = roundMoney(Number(params.amount));
  if (!Number.isFinite(payAmount) || payAmount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  try {
    await runTransaction(db, async (tx) => {
      const payRef = doc(db, 'payments', params.clientRequestId);
      const existingPay = await tx.get(payRef);
      if (existingPay.exists()) return;

      const supplierRef = doc(db, 'suppliers', params.supplierId);
      const suppSnap = await tx.get(supplierRef);
      if (!suppSnap.exists()) throw new Error('Supplier not found.');
      const supplier = suppSnap.data() as Supplier;

      if (payAmount > supplier.remainingBalance) {
        throw new Error(`Payment (${payAmount}) exceeds payable balance (${supplier.remainingBalance}).`);
      }

      let purchaseRef: ReturnType<typeof doc> | null = null;
      let purchase: Purchase | null = null;
      if (params.purchaseId) {
        purchaseRef = doc(db, 'purchases', params.purchaseId);
        const pSnap = await tx.get(purchaseRef);
        if (!pSnap.exists()) throw new Error('Purchase order not found.');
        purchase = pSnap.data() as Purchase;
        if (payAmount > purchase.remainingBalance) {
          throw new Error(`Payment exceeds purchase remaining balance (${purchase.remainingBalance}).`);
        }
      }

      const now = Date.now();
      if (purchaseRef && purchase) {
        const nextPaid = roundMoney(purchase.amountPaid + payAmount);
        const nextRem = roundMoney(Math.max(0, purchase.totalAmount - nextPaid));
        tx.update(purchaseRef, {
          amountPaid: nextPaid,
          remainingBalance: nextRem,
          paymentStatus: nextRem === 0 ? 'paid' : 'partial',
          updatedAtMs: now,
        });
      }

      tx.update(supplierRef, {
        totalPaid: roundMoney((supplier.totalPaid || 0) + payAmount),
        remainingBalance: roundMoney(Math.max(0, (supplier.remainingBalance || 0) - payAmount)),
        updatedAtMs: now,
      });

      const payment: Payment = {
        id: params.clientRequestId,
        shopId: params.shopId,
        ownerUid: params.ownerUid,
        direction: 'outgoing',
        partyType: 'supplier',
        partyId: supplier.id,
        partyName: supplier.name,
        ...(purchase ? { relatedPurchaseId: purchase.id } : {}),
        method: params.method,
        amount: payAmount,
        transactionRef: params.transactionRef.trim().slice(0, 100),
        notes: (
          params.notes.trim() ||
          (purchase ? `Payment for ${purchase.purchaseNumber}` : `Payment to ${supplier.name}`)
        ).slice(0, 300),
        clientRequestId: params.clientRequestId,
        createdAtMs: now,
        updatedAtMs: now,
      };
      tx.set(payRef, payment);
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('exceeds')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `payments/${params.clientRequestId}`);
  }
}

// ── Expenses ────────────────────────────────────────────────────────────────
export async function fetchExpenses(shopId: string, ownerUid: string): Promise<Expense[]> {
  const list = await fetchByOwner<Expense>('expenses', shopId, ownerUid);
  return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

export async function createExpense(
  shopId: string,
  ownerUid: string,
  input: { title: string; category: string; amount: number; notes: string }
): Promise<Expense> {
  const amount = roundMoney(Number(input.amount));
  if (!input.title.trim()) throw new Error('Expense title is required.');
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Amount must be positive.');
  const id = makeId('exp');
  const now = Date.now();
  const expense: Expense = {
    id,
    shopId,
    ownerUid,
    title: input.title.trim().slice(0, 120),
    category: (input.category.trim() || 'General').slice(0, 60),
    amount,
    notes: input.notes.trim().slice(0, 300),
    createdAtMs: now,
    updatedAtMs: now,
  };
  try {
    await setDoc(doc(db, 'expenses', id), expense);
    return expense;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `expenses/${id}`);
  }
}

export async function deleteExpense(expenseId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'expenses', expenseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `expenses/${expenseId}`);
  }
}

// ── Settings ────────────────────────────────────────────────────────────────
export async function updateShopProfile(
  shopId: string,
  patch: Partial<
    Pick<
      Shop,
      | 'shopName'
      | 'ownerName'
      | 'phone'
      | 'address'
      | 'logoUrl'
      | 'gstEnabled'
      | 'gstin'
      | 'defaultGstPercent'
      | 'currencySymbol'
      | 'billPrefix'
    >
  >
): Promise<void> {
  try {
    await updateDoc(doc(db, 'shops', shopId), {
      ...patch,
      updatedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}`);
  }
}

export async function updateAppSettings(
  shopId: string,
  patch: Partial<
    Pick<
      AppSettings,
      | 'theme'
      | 'language'
      | 'voiceName'
      | 'voiceRate'
      | 'lowStockNotifications'
      | 'allowNegativeStock'
      | 'invoiceFooterNote'
    >
  >
): Promise<void> {
  try {
    await updateDoc(doc(db, 'app_settings', shopId), {
      ...patch,
      updatedAtMs: Date.now(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `app_settings/${shopId}`);
  }
}
