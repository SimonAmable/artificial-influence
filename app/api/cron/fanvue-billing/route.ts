import { NextResponse } from "next/server"

import { isFanvueBillingProduct } from "@/lib/billing/require-stripe-billing"
import { getFanvueBillingOwnerToken } from "@/lib/fanvue/billing-config"

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse(null, { status: 401 })
  }
  if (!isFanvueBillingProduct()) return new NextResponse(null, { status: 204 })

  try {
    if (!await getFanvueBillingOwnerToken()) throw new Error("Billing connection is not configured")
    return new NextResponse(null, { status: 204 })
  } catch {
    console.error("[fanvue/billing] Owner authorization refresh failed")
    return NextResponse.json({ error: "Fanvue billing authorization is unavailable" }, { status: 503 })
  }
}
