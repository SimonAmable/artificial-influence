import { NextResponse, type NextRequest } from "next/server"

import { normalizeAffiliateCode, validateAffiliateCodeFormat } from "@/lib/affiliate/utils"
import { REFERRAL_INVITE_COOKIE, normalizeInviteCode } from "@/lib/referrals/shared"
import { createClient } from "@/lib/supabase/server"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

/**
 * Links a signed-in account to whoever brought it here: the invite cookie from /r/<code>
 * and, separately, an affiliate ?ref= code kept in the browser.
 */
export async function POST(request: NextRequest) {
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

  let body: { affiliateCode?: unknown } = {}
  try {
    body = (await request.json()) as typeof body
  } catch {
    // An empty body is fine: only the cookie may be present.
  }

  let invite: string | null = null
  const inviteCode = normalizeInviteCode(request.cookies.get(REFERRAL_INVITE_COOKIE)?.value)
  if (inviteCode) {
    const { data, error } = await admin.rpc("claim_referral", {
      p_referred_user_id: user.id,
      p_code: inviteCode,
    })
    if (error) {
      console.error("[referrals] claim failed:", error.message)
      return NextResponse.json({ error: "Could not save invite" }, { status: 500 })
    }
    invite = typeof data === "string" ? data : null
  }

  let affiliate: "saved" | "ignored" | null = null
  const rawAffiliate = typeof body.affiliateCode === "string" ? body.affiliateCode : ""
  if (rawAffiliate && validateAffiliateCodeFormat(rawAffiliate)) {
    affiliate = "ignored"
    const code = normalizeAffiliateCode(rawAffiliate)
    const { data: affiliateRow } = await admin
      .from("affiliates")
      .select("user_id")
      .eq("code", code)
      .eq("status", "active")
      .maybeSingle()
    if (affiliateRow && affiliateRow.user_id !== user.id) {
      const { error } = await admin
        .from("profiles")
        .update({ affiliate_ref_code: code })
        .eq("id", user.id)
        .is("affiliate_ref_code", null)
      if (!error) affiliate = "saved"
    }
  }

  const response = NextResponse.json({ invite, affiliate })
  if (inviteCode) response.cookies.delete(REFERRAL_INVITE_COOKIE)
  return response
}
