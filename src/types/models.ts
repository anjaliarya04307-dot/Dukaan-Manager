export type NavSection =
  | 'dashboard'
  | 'products'
  | 'inventory'
  | 'billing'
  | 'customers'
  | 'suppliers'
  | 'payments'
  | 'udhaar'
  | 'reports'
  | 'assistant'
  | 'settings';

export interface BaseRecord {
  id: string;
  shopId: string;
  ownerUid: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UserProfile {
  id: string;
  email: string;
  ownerName: string;
  phone: string;
  shopId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface Shop extends BaseRecord {
  shopName: string;
  ownerName: string;
  phone: string;
  address?: string;
  logoUrl?: string;
  gstEnabled: boolean;
  gstin?: string;
  defaultGstPercent: number;
  currencySymbol: string;
  billPrefix: string;
  lastBillSequence: number;
  lastPurchaseSequence?: number;
}

export interface Category extends BaseRecord {
  name: string;
}

export type ProductUnit = 'piece' | 'kg' | 'gram' | 'litre' | 'ml' | 'packet' | 'box' | 'dozen';

export interface Product extends BaseRecord {
  name: string;
  imageUrl?: string;
  sku?: string;
  barcode?: string;
  categoryId?: string;
  categoryName?: string;
  purchasePrice: number;
  sellingPrice: number;
  stockQty: number;
  minStockAlert: number;
  unit: ProductUnit;
  description?: string;
  isArchived: boolean;
}

export type StockMovementType =
  | 'opening'
  | 'sale'
  | 'purchase'
  | 'manual_add'
  | 'manual_deduct'
  | 'damaged'
  | 'return_in'
  | 'return_out';

export interface StockMovement extends BaseRecord {
  productId: string;
  productName: string;
  type: StockMovementType;
  quantityDelta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  referenceId: string;
}

export interface Customer extends BaseRecord {
  name: string;
  phone: string;
  address?: string;
  notes?: string;
  totalPurchases: number;
  totalPayments: number;
  outstandingUdhaar: number;
  isArchived: boolean;
}

export interface Supplier extends BaseRecord {
  name: string;
  phone: string;
  address?: string;
  notes?: string;
  totalPurchases: number;
  totalPaid: number;
  remainingBalance: number;
  isArchived?: boolean;
}

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'bank_transfer' | 'other';
export type BillPaymentStatus = 'paid' | 'partial' | 'unpaid';

export interface Bill extends BaseRecord {
  billNumber: string;
  clientRequestId: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  subtotal: number;
  discountAmount?: number;
  taxPercent?: number;
  taxAmount?: number;
  grandTotal: number;
  amountPaid: number;
  remainingBalance: number;
  paymentStatus: BillPaymentStatus;
  paymentMethod: PaymentMethod;
  notes?: string;
}

export interface BillItem extends BaseRecord {
  billId: string;
  billNumber: string;
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  purchasePriceSnapshot: number;
  sellingPrice: number;
  discount: number;
  lineTotal: number;
}

export type PaymentDirection = 'received' | 'outgoing';

export interface Payment extends BaseRecord {
  direction: PaymentDirection;
  partyType: 'customer' | 'supplier';
  partyId: string;
  partyName: string;
  relatedBillId?: string;
  relatedBillNumber?: string;
  relatedPurchaseId?: string;
  method: PaymentMethod;
  amount: number;
  transactionRef?: string;
  notes?: string;
  clientRequestId: string;
}

export interface Purchase extends BaseRecord {
  purchaseNumber: string;
  supplierId: string;
  supplierName: string;
  totalAmount: number;
  amountPaid: number;
  remainingBalance: number;
  paymentStatus: BillPaymentStatus;
  notes?: string;
}

export interface PurchaseItem extends BaseRecord {
  purchaseId: string;
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
}

export interface Expense extends BaseRecord {
  title: string;
  category: string;
  amount: number;
  notes?: string;
}

export interface AppNotification extends BaseRecord {
  title: string;
  message: string;
  type: 'low_stock' | 'udhaar_due' | 'system';
  isRead: boolean;
}

export interface AppSettings extends BaseRecord {
  theme: 'light' | 'dark';
  language: 'en' | 'hi' | 'hinglish';
  voiceName?: string;
  voiceRate: number;
  lowStockNotifications: boolean;
  allowNegativeStock: boolean;
  invoiceFooterNote?: string;
}

export interface PendingAssistantAction {
  type: 'prepare_bill' | 'record_payment' | 'adjust_stock';
  summary: string;
  payload: Record<string, string | number>;
}
