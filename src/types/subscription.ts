/**
 * Dukaan Manager subscription types (architecture scaffold only — billing is NOT active).
 *
 * Distinct from the shopkeeper's customer/supplier ledger `Payment` records in models.ts,
 * which track offline shop Cash/UPI/Credit/Udhaar entries and have no payment gateway.
 */

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'grace_period'
  | 'on_hold'
  | 'cancelled'
  | 'expired';

export type SubscriptionPlatform = 'google_play' | 'web_pending' | 'none';

export interface SubscriptionPlanSpec {
  id: 'dukaan_pro_monthly';
  displayName: string;
  priceInr: number;
  billingPeriod: 'monthly';
  trialDays: number;
  /** Must be supplied via env / Play Console — never invent a live SKU in source code. */
  playProductIdEnvKey: 'GOOGLE_PLAY_PRODUCT_ID';
  /** Proposed daily server-enforced AI limits (adjust before activation). */
  aiDailyChatLimitTrial: number;
  aiDailyChatLimitPaid: number;
  aiDailyTtsLimitTrial: number;
  aiDailyTtsLimitPaid: number;
}

export const SUBSCRIPTION_PLAN_SPEC: SubscriptionPlanSpec = {
  id: 'dukaan_pro_monthly',
  displayName: 'Dukaan Manager Pro',
  priceInr: 199,
  billingPeriod: 'monthly',
  trialDays: 7,
  playProductIdEnvKey: 'GOOGLE_PLAY_PRODUCT_ID',
  aiDailyChatLimitTrial: 25,
  aiDailyChatLimitPaid: 200,
  aiDailyTtsLimitTrial: 25,
  aiDailyTtsLimitPaid: 200,
};

/**
 * Intended Firestore document schema at `subscriptions/{ownerUid}`.
 * Writes must be SERVER-ONLY (Firebase Admin SDK) after Google Play purchase verification.
 * Client apps may only READ their own document (`request.auth.uid == ownerUid`).
 */
export interface SubscriptionRecord {
  ownerUid: string;
  planId: SubscriptionPlanSpec['id'];
  status: SubscriptionStatus;
  platform: SubscriptionPlatform;
  /** Google Play Console product/base-plan ID returned after verification (empty during trial). */
  productId?: string;
  /** SHA-256 hash of purchase token for idempotency & audit (never store raw token in client-readable doc). */
  purchaseTokenHash?: string;
  /** Epoch ms timestamps (UTC). */
  trialStartedAtMs?: number;
  trialEndsAtMs?: number;
  currentPeriodStartMs?: number;
  currentPeriodEndMs?: number;
  gracePeriodEndsAtMs?: number;
  autoRenewing?: boolean;
  cancelReason?: string;
  lastVerifiedAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SubscriptionAccessEvaluation {
  status: SubscriptionStatus;
  hasFullAccess: boolean;
  inGracePeriod: boolean;
  daysRemaining: number;
  aiDailyChatLimit: number;
  aiDailyTtsLimit: number;
  message: string;
}
