import { getFanvueAppUuid, getFanvuePlanUuid, type FanvuePlanKey } from "@/lib/fanvue/app-store"
import { fanvueApiRequest } from "@/lib/fanvue/client"
import { FANVUE_CREDIT_PACKS, type FanvueCreditPack } from "@/lib/fanvue/credit-packs"
import { getValidFanvueAccessToken } from "@/lib/fanvue/token-service"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

/** Monthly credit grants per Fanvue plan (Presence Studio). */
export const FANVUE_MONTHLY_CREDITS: Record<FanvuePlanKey, number> = {
  free: 10,
  starter: 200,
  pro: 1000,
}

function getFanvueCreditItemUuid(credits: FanvueCreditPack["credits"]): string | undefined {
  return process.env[`FANVUE_ITEM_CREDITS_${credits}_UUID`]?.trim() ||
    process.env[`NEXT_PUBLIC_FANVUE_ITEM_CREDITS_${credits}_UUID`]?.trim()
}

type FanvueAppPricing = {
  pricingPlans: Array<{
    uuid: string
    billingType: string
    price: number
    currencyCode: string
    status: string
    checkoutUrl: string | null
  }>
}

export async function getFanvueCreditCheckoutUrl(pack: FanvueCreditPack): Promise<string | null> {
  const itemUuid = getFanvueCreditItemUuid(pack.credits)
  const appUuid = getFanvueAppUuid()
  const connectionId = process.env.FANVUE_BILLING_CONNECTION_ID?.trim()
  const userId = process.env.FANVUE_BILLING_USER_ID?.trim()
  const supabase = createServiceRoleClient()
  if (!itemUuid || !appUuid || !connectionId || !userId || !supabase) return null

  const { accessToken } = await getValidFanvueAccessToken(supabase, { connectionId, userId })
  const { pricingPlans } = await fanvueApiRequest<FanvueAppPricing>({
    accessToken,
    path: `/apps/${encodeURIComponent(appUuid)}/subscription-status`,
  })
  const item = pricingPlans.find((entry) => entry.uuid.toLowerCase() === itemUuid.toLowerCase())
  if (item?.billingType !== "one_time" || item.status !== "active" || item.price !== pack.amountCents || item.currencyCode !== "USD") {
    return null
  }

  const url = item.checkoutUrl
  return url && /^https:\/\/www\.fanvue\.com\/checkout\/app_[\w-]+$/.test(url) ? url : null
}

export function resolveFanvuePlanKeyFromUuid(planUuid: string | null | undefined): FanvuePlanKey | null {
  if (!planUuid) return null
  const normalized = planUuid.trim().toLowerCase()
  const entries: FanvuePlanKey[] = ["free", "starter", "pro"]
  for (const key of entries) {
    const envUuid = getFanvuePlanUuid(key)
    if (envUuid && envUuid.toLowerCase() === normalized) {
      return key
    }
  }
  return null
}

export function creditsForFanvuePlanUuid(planUuid: string | null | undefined): number {
  const key = resolveFanvuePlanKeyFromUuid(planUuid)
  if (!key) return 0
  return FANVUE_MONTHLY_CREDITS[key]
}

export function creditsForFanvueItemUuid(itemUuid: string | null | undefined): number {
  if (!itemUuid?.trim()) return 0
  const normalized = itemUuid.trim().toLowerCase()
  return FANVUE_CREDIT_PACKS.find(({ credits }) =>
    getFanvueCreditItemUuid(credits)?.toLowerCase() === normalized ||
    process.env[`NEXT_PUBLIC_FANVUE_ITEM_CREDITS_${credits}_UUID`]?.trim().toLowerCase() === normalized
  )?.credits ?? 0
}

export function fanvuePlanDisplayName(planKey: FanvuePlanKey): string {
  switch (planKey) {
    case "free":
      return "Free"
    case "starter":
      return "Starter"
    case "pro":
      return "Pro"
    default: {
      const _exhaustive: never = planKey
      return _exhaustive
    }
  }
}

export function fanvueExternalSubscriptionId(subscriptionId: string): string {
  return `fanvue:${subscriptionId}`
}
