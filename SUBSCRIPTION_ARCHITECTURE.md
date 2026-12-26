# Dukaan Manager Subscription Architecture (Design Scaffold — Not Active)

> **Status:** Architecture and TypeScript types/helpers only (`src/types/subscription.ts`, `src/utils/subscriptionHelpers.ts`). **Real billing is NOT enabled**, no Play Console product IDs have been invented, and no user is locked out.

## Clear Separation of Payment Systems
| System | Purpose | Storage | Status |
|---|---|---|---|
| **Shopkeeper Ledger Payments** | Tracks a shop's own Cash, UPI, Card, Bank, and Udhaar entries with customers/suppliers | Firestore `payments` | **Live** (no gateway) |
| **Dukaan Manager Subscription** | Charges shop owners for using Dukaan Manager (**7-day free trial**, then **₹199/month**) | Firestore `subscriptions/{ownerUid}` (proposed) | **Planned / Not Active** |

---

## 1. Plan Model
- **Free Trial:** 7 days (`trialDays: 7`) starting once per `ownerUid` (server-assigned on account/shop creation so clients cannot reset trial dates).
- **Paid Plan:** ₹199/month (`billingPeriod: 'monthly'`), auto-renewing via **Google Play Billing** for Android app subscriptions.
- **Product ID:** Provided strictly via server environment variable `GOOGLE_PLAY_PRODUCT_ID` (never hardcoded or invented).

## 2. Why Google Play Billing (Android) + Server Verification
- Digital subscriptions sold inside a Google Play–distributed Android APK must use **Google Play Billing Library**.
- The Android client **never** grants itself access. Flow:
  1. Android client opens Play Billing purchase sheet for `GOOGLE_PLAY_PRODUCT_ID`.
  2. Google Play returns a `purchaseToken`.
  3. Android client sends `{ purchaseToken, productId }` with its Firebase ID token (`Authorization: Bearer ...`) to `POST /api/subscription/verify-play`.
  4. Backend calls Google Play Developer API (`purchases.subscriptionsv2.get`) using a server-side service account (never shipped to client).
  5. Backend verifies package name (`in.dukaanmanager.app`), product ID, expiry timestamp, payment state, and acknowledges the purchase (`purchases.subscriptions.acknowledge`).
  6. Backend stores the normalized status in Firestore `subscriptions/{ownerUid}` via Firebase Admin SDK, saving only a **SHA-256 hash** of the `purchaseToken` (`purchaseTokenHash`) for idempotency/deduplication across accounts.

## 3. Lifecycle State Machine (`evaluateSubscriptionAccess`)
Handled by pure helper `src/utils/subscriptionHelpers.ts`:
- `trialing` — Full access while `nowMs <= trialEndsAtMs` (lower AI daily quota: proposed `25` chat + `25` TTS/day).
- `active` — Full access while `nowMs <= currentPeriodEndMs` (paid AI quota: proposed `200` chat + `200` TTS/day).
- `grace_period` — Renewal failed; Google Play retries payment while `nowMs <= gracePeriodEndsAtMs`. Keep full access with a gentle renewal banner.
- `on_hold` — Grace period ended without payment. Pause paid writes / AI usage until payment method is updated (keep read/export access to shopkeeper's own data!).
- `cancelled` — User turned off auto-renew; keep full access until `currentPeriodEndMs`, then transition to `expired`.
- `expired` — Safe fail-closed state (AI routes return HTTP `402 Payment Required` with clear renewal message; existing shop records remain readable/exportable so merchant data is never held hostage).

## 4. Real-Time Developer Notifications (Renewal, Cancellation, Hold, Expiry)
Configure a **Google Cloud Pub/Sub** topic connected to Play Console RTDN pushing to a verified backend webhook (`POST /api/webhooks/google-play-rtdn`):
- Verify the Pub/Sub OIDC JWT signature and expected audience/service account email before parsing any payload.
- Re-query `purchases.subscriptionsv2.get` as the single source of truth on every notification (never trust the notification state alone).
- Deduplicate events with `eventId` / `messageId` and handle out-of-order deliveries using `lastVerifiedAtMs`.

## 5. Proposed Firestore Schema & Rules (NOT Yet Applied to `firestore.rules`)
- **Collection:** `subscriptions/{ownerUid}` (one document per owner UID).
- **Proposed Rules Snippet (apply ONLY when activating billing):**
  ```javascript
  match /subscriptions/{userId} {
    allow get: if isSignedIn() && userId == request.auth.uid;
    allow list, create, update, delete: if false; // Server-side Admin SDK only
  }
  ```
- **Daily AI Usage Counter:** `ai_usage/{ownerUid}_{YYYY-MM-DD}` (IST date key), updated atomically inside a server-side Firestore transaction before calling Gemini. Client read/write denied (`allow read, write: if false`).

## 6. Server-Side AI Usage Enforcement Plan
1. Keep existing per-IP and per-user rate limiters (`server.ts:276-316`) for burst/abuse protection.
2. When billing is approved and active, add a `requireSubscriptionAndAiQuota` middleware *after* `requireFirebaseAuth` on `/api/assistant/chat`, `/api/assistant/parse-date`, and `/api/assistant/tts`.
3. Enforce daily quotas in IST (`Asia/Kolkata`) using `ai_usage/{uid}_{dateKey}` transactions; return HTTP `402` if expired/on_hold or HTTP `429` with `Retry-After` if daily quota is exhausted.
4. Keep `/api/health` and read-only shop export unaffected.

## 7. Account Access & Decisions Required Before Activation
1. **Google Play Console account** & merchant profile verification (India GST/bank details).
2. Create the real **₹199/month subscription product + 7-day free trial offer** in Play Console and provide the real `GOOGLE_PLAY_PRODUCT_ID`.
3. Create a **service account** granted Play Developer API permissions (Financial/Order access for `in.dukaanmanager.app`) and store credentials strictly as server-side secrets.
4. Configure **Cloud Pub/Sub RTDN topic & push endpoint** for automatic renewal/cancel/hold updates.
5. Confirm **web/PWA payment strategy** (if charging directly outside Android Play Store, e.g., Razorpay, plus GST invoicing compliance).
6. Approve updating `firestore.rules` with server-only `subscriptions` and `ai_usage` rules and turning on enforcement.
