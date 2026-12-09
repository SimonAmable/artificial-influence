import { NextRequest, NextResponse } from "next/server"

import { isFanvueBillingProduct } from "@/lib/billing/require-stripe-billing"
import { getFanvueAppStoreListingUrl } from "@/lib/fanvue/app-store"
import { getFanvueCreditCatalog, getFanvueCreditCheckoutUrl, getFanvueCreditPackAvailability } from "@/lib/fanvue/billing-config"
import { FANVUE_CREDIT_PACKS, findFanvueCreditPack } from "@/lib/fanvue/credit-packs"
import { createFanvueCreditPurchaseReference } from "@/lib/fanvue/credit-purchase-reference"
import { createClient } from "@/lib/supabase/server"

export async function GET() {
  if (!isFanvueBillingProduct()) return new NextResponse(null, { status: 404 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== process.env.FANVUE_BILLING_USER_ID?.trim()) {
    return new NextResponse(null, { status: 404 })
  }

  const catalog = await getFanvueCreditCatalog().catch(() => null)
  if (!catalog) return NextResponse.json({ error: "Fanvue pricing could not be read. Check the billing owner connection." }, { status: 503 })
  const packs = FANVUE_CREDIT_PACKS.map((pack) => {
    const { checkoutUrl, status, matches } = getFanvueCreditPackAvailability(pack, catalog)
    return { ...pack, matches, status, checkoutAvailable: Boolean(checkoutUrl) }
  })
  return NextResponse.json({ packs, webhookConfigured: Boolean(process.env.FANVUE_WEBHOOK_SECRET?.trim()) }, {
    headers: { "Cache-Control": "no-store" },
  })
}

export async function POST(request: NextRequest) {
  if (!isFanvueBillingProduct()) {
    return NextResponse.json({ error: "Fanvue billing is not enabled for this product." }, { status: 400 })
  }

  const body: { kind?: unknown; credits?: unknown } | null = await request.json().catch(() => null)
  if (body?.kind === "listing") {
    const url = getFanvueAppStoreListingUrl()
    return url
      ? NextResponse.json({ url })
      : NextResponse.json({ error: "The Fanvue listing is unavailable." }, { status: 503 })
  }

  const pack = findFanvueCreditPack(body?.credits)
  if (body?.kind !== "item" || !pack) {
    return NextResponse.json({ error: "Choose a one-time credit pack." }, { status: 400 })
  }

  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) {
    return NextResponse.json({ error: "Sign in to purchase credits." }, { status: 401 })
  }

  const signingSecret = process.env.FANVUE_WEBHOOK_SECRET?.trim()
  const checkoutUrl = signingSecret ? await getFanvueCreditCheckoutUrl(pack).catch((error) => {
    console.error("[fanvue/checkout] pricing unavailable", error instanceof Error ? error.message : error)
    return null
  }) : null
  if (!checkoutUrl || !signingSecret) {
    return NextResponse.json({ error: "This pack is not available for purchase yet. Please check back later." }, { status: 503 })
  }

  const url = new URL(checkoutUrl)
  url.searchParams.set("client_reference_id", createFanvueCreditPurchaseReference(user.id, pack.credits, signingSecret))
  return NextResponse.json({ url: url.toString() })
}
