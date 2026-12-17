import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { getFanvueAppUuid } from "@/lib/fanvue/app-store"
import {
  creditsForFanvuePlanUuid,
  fanvueExternalSubscriptionId,
  fanvuePlanDisplayName,
  findFanvueCreditPackByItemUuid,
  resolveFanvuePlanKeyFromUuid,
} from "@/lib/fanvue/billing-config"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { readFanvueCreditPurchaseUserId } from "@/lib/fanvue/credit-purchase-reference"
import { getBoundAccount, isFanvueUserId } from "@/lib/fanvue/sign-in"
import { ensureAffiliateReferral } from "@/lib/affiliate/webhook"
import { AFFILIATE_COMMISSION_RATE } from "@/lib/affiliate/utils"
import { recordReferralPurchase } from "@/lib/referrals/server"

export type FanvueSubscriptionMe = {
  appUuid?: string
  userUuid?: string
  hasActiveSubscription?: boolean
  status?: "active" | "pending" | "cancelled" | "none"
  planUuid?: string | null
  planName?: string | null
  currentPeriodEnd?: string | null
  cancelAtPeriodEnd?: boolean
}

export type FanvuePaymentPayload = {
  object?: string
  id?: string
  status?: string
  billing_reason?: "one_time" | "subscription_initial" | "subscription_renewal"
  gross?: number
  currency?: string
  client_reference_id?: string | null
  purchase_reference?: string
  item?: { uuid?: string | null }
  app?: { uuid?: string | null }
  buyer?: { uuid?: string | null }
}

type FanvueSubscriptionPayload = {
  object?: string
  id?: string
  status?: "active" | "cancelled" | "expired"
  cancel_at_period_end?: boolean
  expires_at?: string | null
  created_at?: string | null
  plan?: { uuid?: string | null }
  app?: { uuid?: string | null }
  buyer?: { uuid?: string | null }
}

function getServiceClient(): SupabaseClient {
  const client = createServiceRoleClient()
  if (!client) {
    throw new Error("Service role client is not configured.")
  }
  return client
}

export async function resolveUserIdFromFanvueBuyer(
  buyerUuid: string | null | undefined
): Promise<string | null> {
  if (!buyerUuid?.trim()) return null
  const supabase = getServiceClient()
  const { data, error } = await supabase
    .from("social_connections")
    .select("user_id")
    .eq("provider", "fanvue")
    .eq("provider_account_id", buyerUuid.trim())
    .maybeSingle()

  if (error) {
    console.error("[fanvue/billing] resolve buyer failed:", error.message)
    return null
  }
  return data?.user_id ?? null
}

export async function syncUserProFlag(userId: string): Promise<void> {
  const supabase = getServiceClient()
  const { count, error: countError } = await supabase
    .from("subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .in("status", ["active", "trialing"])

  if (countError) {
    console.error("[fanvue/billing] pro flag count failed:", countError.message)
    return
  }

  const isPro = (count ?? 0) > 0
  const { error } = await supabase
    .from("profiles")
    .update({ is_pro: isPro, updated_at: new Date().toISOString() })
    .eq("id", userId)

  if (error) {
    console.error("[fanvue/billing] pro flag update failed:", error.message)
  }
}

export async function upsertFanvueSubscription(params: {
  userId: string
  fanvueSubscriptionId: string
  fanvuePlanUuid: string | null
  fanvueBuyerUuid: string | null
  status: string
  cancelAtPeriodEnd: boolean
  currentPeriodStart?: string | null
  currentPeriodEnd?: string | null
}): Promise<void> {
  const supabase = getServiceClient()
  const now = new Date().toISOString()
  const externalId = fanvueExternalSubscriptionId(params.fanvueSubscriptionId)

  const { error } = await supabase.from("subscriptions").upsert(
    {
      user_id: params.userId,
      stripe_subscription_id: externalId,
      stripe_customer_id: `fanvue:${params.fanvueBuyerUuid ?? "unknown"}`,
      status: params.status === "cancelled" && params.cancelAtPeriodEnd ? "active" : params.status,
      price_id: params.fanvuePlanUuid ?? "fanvue:unknown",
      quantity: 1,
      cancel_at_period_end: params.cancelAtPeriodEnd,
      current_period_start: params.currentPeriodStart ?? now,
      current_period_end: params.currentPeriodEnd ?? now,
      billing_provider: "fanvue",
      fanvue_subscription_id: params.fanvueSubscriptionId,
      fanvue_plan_uuid: params.fanvuePlanUuid,
      fanvue_buyer_uuid: params.fanvueBuyerUuid,
      updated_at: now,
    },
    { onConflict: "stripe_subscription_id" }
  )

  if (error) {
    throw new Error(error.message)
  }

  await syncUserProFlag(params.userId)
}

export async function grantFanvueMonthlyCredits(params: {
  userId: string
  fanvueSubscriptionId: string
  planUuid: string | null
  invoiceId?: string | null
}): Promise<void> {
  const monthlyCredits = creditsForFanvuePlanUuid(params.planUuid)
  if (monthlyCredits <= 0) {
    console.warn("[fanvue/billing] no credits mapped for plan", params.planUuid)
    return
  }

  const supabase = getServiceClient()
  const externalId = fanvueExternalSubscriptionId(params.fanvueSubscriptionId)

  const { data: subscription, error: subError } = await supabase
    .from("subscriptions")
    .select("last_credit_grant_date, current_period_start, status")
    .eq("stripe_subscription_id", externalId)
    .maybeSingle()

  if (subError) {
    console.error("[fanvue/billing] subscription lookup failed:", subError.message)
    return
  }

  if (subscription?.last_credit_grant_date && subscription.current_period_start) {
    const lastGrant = new Date(subscription.last_credit_grant_date)
    const periodStart = new Date(subscription.current_period_start)
    if (lastGrant >= periodStart) {
      console.log("[fanvue/billing] credits already granted this period", params.fanvueSubscriptionId)
      return
    }
  }

  const { error: addError } = await supabase.rpc("add_credits", {
    user_id: params.userId,
    credits_to_add: monthlyCredits,
  })

  if (addError) {
    console.error("[fanvue/billing] add_credits failed:", addError.message)
    return
  }

  const { error: updateError } = await supabase
    .from("subscriptions")
    .update({ last_credit_grant_date: new Date().toISOString() })
    .eq("stripe_subscription_id", externalId)

  if (updateError) {
    console.warn("[fanvue/billing] last_credit_grant_date update failed:", updateError.message)
  }

  console.log(
    `[fanvue/billing] granted ${monthlyCredits} credits to ${params.userId}` +
      (params.invoiceId ? ` (invoice ${params.invoiceId})` : "")
  )
}

export async function fulfillFanvueCreditPack(params: {
  userId: string
  credits: number
  invoiceId: string
  amountCents: number
}): Promise<void> {
  const supabase = getServiceClient()
  const { error } = await supabase.rpc("fulfill_fanvue_credit_purchase", {
    p_invoice_id: params.invoiceId,
    p_user_id: params.userId,
    p_credits: params.credits,
    p_amount_cents: params.amountCents,
  })

  if (error) {
    throw new Error(error.message)
  }

  console.log(`[fanvue/billing] processed credit pack invoice ${params.invoiceId}`)
}

export async function recordFanvueWebhookEvent(
  eventId: string,
  eventType: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  const supabase = getServiceClient()
  const { error } = await supabase.from("fanvue_webhook_events").insert({
    id: eventId,
    event_type: eventType,
    payload,
  })

  if (!error) return true
  if (error.code === "23505") return false
  throw new Error(error.message)
}

export async function handleFanvueSubscriptionActivated(
  payload: FanvueSubscriptionPayload
): Promise<void> {
  const buyerUuid = payload.buyer?.uuid
  const userId = await resolveUserIdFromFanvueBuyer(buyerUuid)
  if (!userId || !payload.id) {
    console.warn("[fanvue/billing] subscription.activated missing user or id", {
      buyerUuid,
      subscriptionId: payload.id,
    })
    return
  }

  await upsertFanvueSubscription({
    userId,
    fanvueSubscriptionId: payload.id,
    fanvuePlanUuid: payload.plan?.uuid ?? null,
    fanvueBuyerUuid: buyerUuid ?? null,
    status: payload.status === "active" ? "active" : "active",
    cancelAtPeriodEnd: Boolean(payload.cancel_at_period_end),
    currentPeriodStart: payload.created_at ?? new Date().toISOString(),
    currentPeriodEnd: payload.expires_at,
  })
}

export async function handleFanvueSubscriptionCancelChanged(
  payload: FanvueSubscriptionPayload
): Promise<void> {
  const buyerUuid = payload.buyer?.uuid
  const userId = await resolveUserIdFromFanvueBuyer(buyerUuid)
  if (!userId || !payload.id) return

  await upsertFanvueSubscription({
    userId,
    fanvueSubscriptionId: payload.id,
    fanvuePlanUuid: payload.plan?.uuid ?? null,
    fanvueBuyerUuid: buyerUuid ?? null,
    status: payload.cancel_at_period_end ? "active" : payload.status ?? "active",
    cancelAtPeriodEnd: Boolean(payload.cancel_at_period_end),
    currentPeriodEnd: payload.expires_at,
  })
}

export async function handleFanvuePaymentSucceeded(payload: FanvuePaymentPayload, signingSecret: string): Promise<void> {
  if (payload.billing_reason === "one_time") {
    if (payload.id?.startsWith("TEST-")) return
    const appUuid = getFanvueAppUuid()
    if (!appUuid || payload.app?.uuid !== appUuid || payload.object !== "payment" || payload.status !== "succeeded") {
      throw new Error(`Unexpected Fanvue payment resource for invoice ${payload.id}`)
    }

    const pack = findFanvueCreditPackByItemUuid(payload.item?.uuid)
    if (!pack) {
      throw new Error(`Unconfigured Fanvue credit item for invoice ${payload.id}`)
    }

    const amountCents = payload.gross
    if (!payload.id || payload.currency !== "USD" || amountCents === undefined || !Number.isInteger(amountCents) || amountCents < pack.amountCents) {
      console.warn("[fanvue/billing] one-time payment needs reconciliation", payload.id)
      return
    }

    const buyerId = payload.buyer?.uuid?.trim()
    const signedUserId = readFanvueCreditPurchaseUserId(payload.client_reference_id, pack.credits, signingSecret)
    const userId = signedUserId ?? (isFanvueUserId(buyerId) ? await getBoundAccount(getServiceClient(), buyerId) : null)
    if (!userId) {
      console.warn("[fanvue/billing] one-time payment could not be matched to a studio account", payload.id)
      return
    }

    await fulfillFanvueCreditPack({ userId, credits: pack.credits, invoiceId: payload.id, amountCents })
    await recordReferralPurchase(getServiceClient(), {
      userId,
      purchaseKey: `fanvue-invoice:${payload.id}`,
      purchaseCredits: pack.credits,
    })
    return
  }

  const buyerUuid = payload.buyer?.uuid
  const userId = await resolveUserIdFromFanvueBuyer(buyerUuid)
  if (!userId) {
    console.warn("[fanvue/billing] payment.succeeded buyer not linked", buyerUuid)
    return
  }

  const billingReason = payload.billing_reason
  const invoiceId = payload.id ?? `fanvue-payment-${Date.now()}`
  if (billingReason === "subscription_initial" || billingReason === "subscription_renewal") {
    const subscriptionId = payload.purchase_reference
    if (!subscriptionId) {
      console.warn("[fanvue/billing] payment missing purchase_reference", payload.id)
      return
    }

    await grantFanvueMonthlyCredits({
      userId,
      fanvueSubscriptionId: subscriptionId,
      planUuid: payload.item?.uuid ?? null,
      invoiceId,
    })

    const paidCents = typeof payload.gross === "number" && Number.isInteger(payload.gross) ? payload.gross : 0
    if (paidCents > 0 && payload.id) {
      if (billingReason === "subscription_initial") {
        await recordReferralPurchase(getServiceClient(), {
          userId,
          purchaseKey: `fanvue-subscription:${subscriptionId}`,
          purchaseCredits: creditsForFanvuePlanUuid(payload.item?.uuid ?? null),
        })
      }
      await recordFanvueAffiliateCommission({ userId, invoiceId: payload.id, amountCents: paidCents })
    }
  }
}

/**
 * Cash commission for affiliates on Fanvue subscription payments, mirroring the Stripe
 * invoice path (the agreement covers subscription payments only): the user must have
 * arrived through an active affiliate's ?ref= link. Never throws.
 */
async function recordFanvueAffiliateCommission(params: {
  userId: string
  invoiceId: string
  amountCents: number
}): Promise<void> {
  if (params.amountCents <= 0) return
  try {
    const supabase = getServiceClient()
    const { data: profile } = await supabase
      .from("profiles")
      .select("affiliate_ref_code")
      .eq("id", params.userId)
      .maybeSingle()
    const code = (profile as { affiliate_ref_code?: string | null } | null)?.affiliate_ref_code
    if (!code) return

    await ensureAffiliateReferral(supabase, { referredUserId: params.userId, affiliateCodeRaw: code })

    const { data: referral } = await supabase
      .from("affiliate_referrals")
      .select("id, affiliate_id, commission_eligible_until")
      .eq("referred_user_id", params.userId)
      .maybeSingle()
    if (!referral || new Date(referral.commission_eligible_until) < new Date()) return

    const { error } = await supabase.from("affiliate_commissions").insert({
      affiliate_id: referral.affiliate_id,
      referral_id: referral.id,
      stripe_invoice_id: `fanvue:${params.invoiceId}`,
      invoice_amount_cents: params.amountCents,
      commission_rate: AFFILIATE_COMMISSION_RATE,
      commission_amount_cents: Math.round(params.amountCents * AFFILIATE_COMMISSION_RATE),
      currency: "usd",
      status: "pending",
    })
    if (error && error.code !== "23505") {
      console.error("[fanvue/billing] affiliate commission insert failed:", error.message)
    }
  } catch (error) {
    console.error("[fanvue/billing] affiliate commission failed:", error)
  }
}

export function parseFanvueSubscriptionMe(raw: unknown): FanvueSubscriptionMe | null {
  if (!raw || typeof raw !== "object") return null
  return raw as FanvueSubscriptionMe
}

export function fanvuePlanNameFromUuid(planUuid: string | null | undefined): string | null {
  const key = resolveFanvuePlanKeyFromUuid(planUuid)
  return key ? fanvuePlanDisplayName(key) : null
}

export async function getFanvueBillingSummaryForUser(userId: string) {
  const supabase = getServiceClient()
  const { data: subscription } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("user_id", userId)
    .eq("billing_provider", "fanvue")
    .in("status", ["active", "trialing"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!subscription) {
    return {
      billingProvider: "fanvue" as const,
      hasSubscription: false,
      planUuid: null as string | null,
      planName: "Free" as string,
      status: "none" as const,
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null as string | null,
    }
  }

  return {
    billingProvider: "fanvue" as const,
    hasSubscription: true,
    planUuid: subscription.fanvue_plan_uuid as string | null,
    planName:
      fanvuePlanNameFromUuid(subscription.fanvue_plan_uuid as string | null) ?? "Paid",
    status: subscription.status as string,
    cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
    currentPeriodEnd: subscription.current_period_end as string | null,
  }
}
