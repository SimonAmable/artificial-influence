import { NextResponse } from "next/server"

import { createServiceRoleClient } from "@/lib/supabase/service-role"

/** Pays out invite rewards whose 14-day hold has passed. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse(null, { status: 401 })
  }

  const admin = createServiceRoleClient()
  if (!admin) {
    return NextResponse.json({ error: "Server configuration error" }, { status: 500 })
  }

  const { data, error } = await admin.rpc("grant_due_referral_rewards", { p_referrer_id: null })
  if (error) {
    console.error("[referrals] cron grant failed:", error.message)
    return NextResponse.json({ error: "Grant failed" }, { status: 500 })
  }
  return NextResponse.json({ granted: data ?? 0 })
}
