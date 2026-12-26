import {
  SUBSCRIPTION_PLAN_SPEC,
  type SubscriptionAccessEvaluation,
  type SubscriptionRecord,
} from '../types/subscription';

const DAY_MS = 86_400_000;

/**
 * Pure entitlement evaluator for unit testing and future server/UI reuse.
 * NOT currently enforced anywhere in the app — billing activation requires explicit approval.
 */
export function evaluateSubscriptionAccess(
  record: SubscriptionRecord | null | undefined,
  nowMs: number = Date.now()
): SubscriptionAccessEvaluation {
  if (!record) {
    return {
      status: 'expired',
      hasFullAccess: false,
      inGracePeriod: false,
      daysRemaining: 0,
      aiDailyChatLimit: 0,
      aiDailyTtsLimit: 0,
      message: 'No active trial or subscription found.',
    };
  }

  // 1) Active paid period
  if (
    record.status === 'active' &&
    typeof record.currentPeriodEndMs === 'number' &&
    nowMs <= record.currentPeriodEndMs
  ) {
    const daysRemaining = Math.max(0, Math.ceil((record.currentPeriodEndMs - nowMs) / DAY_MS));
    return {
      status: 'active',
      hasFullAccess: true,
      inGracePeriod: false,
      daysRemaining,
      aiDailyChatLimit: SUBSCRIPTION_PLAN_SPEC.aiDailyChatLimitPaid,
      aiDailyTtsLimit: SUBSCRIPTION_PLAN_SPEC.aiDailyTtsLimitPaid,
      message: `Subscription active (${daysRemaining} day(s) left in current billing cycle).`,
    };
  }

  // 2) Cancelled but still inside already-paid period
  if (
    record.status === 'cancelled' &&
    typeof record.currentPeriodEndMs === 'number' &&
    nowMs <= record.currentPeriodEndMs
  ) {
    const daysRemaining = Math.max(0, Math.ceil((record.currentPeriodEndMs - nowMs) / DAY_MS));
    return {
      status: 'cancelled',
      hasFullAccess: true,
      inGracePeriod: false,
      daysRemaining,
      aiDailyChatLimit: SUBSCRIPTION_PLAN_SPEC.aiDailyChatLimitPaid,
      aiDailyTtsLimit: SUBSCRIPTION_PLAN_SPEC.aiDailyTtsLimitPaid,
      message: `Subscription cancelled; access remains until period ends (${daysRemaining} day(s) left).`,
    };
  }

  // 3) Grace period (payment retry window after renewal failure)
  if (
    record.status === 'grace_period' &&
    typeof record.gracePeriodEndsAtMs === 'number' &&
    nowMs <= record.gracePeriodEndsAtMs
  ) {
    const daysRemaining = Math.max(0, Math.ceil((record.gracePeriodEndsAtMs - nowMs) / DAY_MS));
    return {
      status: 'grace_period',
      hasFullAccess: true,
      inGracePeriod: true,
      daysRemaining,
      aiDailyChatLimit: SUBSCRIPTION_PLAN_SPEC.aiDailyChatLimitPaid,
      aiDailyTtsLimit: SUBSCRIPTION_PLAN_SPEC.aiDailyTtsLimitPaid,
      message: `Payment renewal pending; grace period ends in ${daysRemaining} day(s).`,
    };
  }

  // 4) Free trial (7 days)
  if (
    record.status === 'trialing' &&
    typeof record.trialEndsAtMs === 'number' &&
    nowMs <= record.trialEndsAtMs
  ) {
    const daysRemaining = Math.max(0, Math.ceil((record.trialEndsAtMs - nowMs) / DAY_MS));
    return {
      status: 'trialing',
      hasFullAccess: true,
      inGracePeriod: false,
      daysRemaining,
      aiDailyChatLimit: SUBSCRIPTION_PLAN_SPEC.aiDailyChatLimitTrial,
      aiDailyTtsLimit: SUBSCRIPTION_PLAN_SPEC.aiDailyTtsLimitTrial,
      message: `Free trial active (${daysRemaining} day(s) remaining).`,
    };
  }

  // 5) Account hold (access paused while user fixes payment method)
  if (record.status === 'on_hold') {
    return {
      status: 'on_hold',
      hasFullAccess: false,
      inGracePeriod: false,
      daysRemaining: 0,
      aiDailyChatLimit: 0,
      aiDailyTtsLimit: 0,
      message: 'Subscription is on hold pending payment update.',
    };
  }

  // 6) Expired fallback (safe fail-closed)
  return {
    status: 'expired',
    hasFullAccess: false,
    inGracePeriod: false,
    daysRemaining: 0,
    aiDailyChatLimit: 0,
    aiDailyTtsLimit: 0,
    message: 'Trial or subscription has expired.',
  };
}
