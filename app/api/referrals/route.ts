import { NextResponse } from "next/server"

import { getReferralOverview } from "@/lib/referrals/server"
import { createClient } from "@/lib/supabase/server"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

export async function GET(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const admin = createServiceRoleClient()
  if (!admin) {
    return NextResponse.json({ error: "Server configuration error" }, { status: 500 })
  }

  try {
    const overview = await getReferralOverview(admin, {
      userId: user.id,
      origin: new URL(request.url).origin,
    })
    return NextResponse.json(overview, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("[referrals] overview failed:", error)
    return NextResponse.json({ error: "Could not load referrals" }, { status: 500 })
  }
}
