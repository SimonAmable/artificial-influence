import { getFanvueAppUuid, getFanvuePlanUuid, type FanvuePlanKey } from "@/lib/fanvue/app-store"
import { fanvueApiRequest } from "@/lib/fanvue/client"
import { FANVUE_CREDIT_PACKS, type FanvueCreditPack } from "@/lib/fanvue/credit-packs"
import { getValidFanvueAccessToken } from "@/lib/fanvue/token-service"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

/** Monthly credit grants per Fanvue plan (Presence Studio). */
export const FANVUE_MONTHLY_CREDITS: Record<FanvuePlanKey, number> = {
  free: 50,
  starter: 1000,
  pro: 5000,
}

function getFanvueCreditItemUuid(itemKey: FanvueCreditPack["itemKey"]): string | undefined {
  return process.env[`FANVUE_ITEM_CREDITS_${itemKey}_UUID`]?.trim() ||
    process.env[`NEXT_PUBLIC_FANVUE_ITEM_CREDITS_${itemKey}_UUID`]?.trim()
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

export async function getFanvueBillingOwnerToken(): Promise<string | null> {
  const connectionId = process.env.FANVUE_BILLING_CONNECTION_ID?.trim()
  const userId = process.env.FANVUE_BILLING_USER_ID?.trim()
  const supabase = createServiceRoleClient()
  if (!connectionId || !userId || !supabase) return null

  const { accessToken } = await getValidFanvueAccessToken(supabase, { connectionId, userId })
  return accessToken
}

export async function getFanvueCreditCatalog(): Promise<FanvueAppPricing | null> {
  const appUuid = getFanvueAppUuid()
  const accessToken = appUuid ? await getFanvueBillingOwnerToken() : null
  if (!appUuid || !accessToken) return null

  const catalog = await fanvueApiRequest<FanvueAppPricing>({
    accessToken,
    path: `/apps/${encodeURIComponent(appUuid)}/subscription-status`,
    cache: "no-store",
  })
  return Array.isArray(catalog?.pricingPlans) ? catalog : null
}

export function getFanvueCreditPackAvailability(
  pack: FanvueCreditPack,
  catalog: FanvueAppPricing | null,
) {
  const itemUuid = getFanvueCreditItemUuid(pack.itemKey)?.toLowerCase()
  const item = itemUuid ? catalog?.pricingPlans.find((entry) => entry.uuid?.toLowerCase() === itemUuid) : undefined
  const matches = item?.billingType === "one_time" && item.price === pack.amountCents && item.currencyCode === "USD"
  const url = matches && item.status === "active" ? item.checkoutUrl : null

  return {
    matches,
    status: item?.status ?? "missing",
    checkoutUrl: url && /^https:\/\/www\.fanvue\.com\/checkout\/app_[\w-]+$/.test(url) ? url : null,
  }
}

export async function getFanvueCreditCheckoutUrl(pack: FanvueCreditPack): Promise<string | null> {
  if (!getFanvueCreditItemUuid(pack.itemKey)) return null
  return getFanvueCreditPackAvailability(pack, await getFanvueCreditCatalog()).checkoutUrl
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

export function findFanvueCreditPackByItemUuid(itemUuid: string | null | undefined): FanvueCreditPack | undefined {
  if (!itemUuid?.trim()) return undefined
  const normalized = itemUuid.trim().toLowerCase()
  return FANVUE_CREDIT_PACKS.find(({ itemKey }) =>
    getFanvueCreditItemUuid(itemKey)?.toLowerCase() === normalized ||
    process.env[`NEXT_PUBLIC_FANVUE_ITEM_CREDITS_${itemKey}_UUID`]?.trim().toLowerCase() === normalized
  )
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
