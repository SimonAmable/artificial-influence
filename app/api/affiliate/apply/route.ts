import { NextResponse } from "next/server"

import { parseAffiliateApplication } from "@/lib/affiliate/application"
import { getAffiliateProgramAgreementText } from "@/lib/affiliate/get-affiliate-agreement-text"
import { createClient } from "@/lib/supabase/server"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let body: Record<string, unknown>
  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const parsed = parseAffiliateApplication(body)
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }
  const application = parsed.value

  const admin = createServiceRoleClient()
  if (!admin) {
    return NextResponse.json({ error: "Server configuration error" }, { status: 500 })
  }

  const [{ data: affiliate }, { data: existing }] = await Promise.all([
    admin.from("affiliates").select("id").eq("user_id", user.id).maybeSingle(),
    admin.from("affiliate_applications").select("id, status").eq("user_id", user.id).maybeSingle(),
  ])
  if (affiliate) {
    return NextResponse.json({ error: "You're already an affiliate." }, { status: 409 })
  }
  if (existing && existing.status !== "rejected") {
    return NextResponse.json({ error: "Your application is already in review." }, { status: 409 })
  }

  const [{ data: codeTaken }, { data: codePending }] = await Promise.all([
    admin.from("affiliates").select("id").eq("code", application.requestedCode).maybeSingle(),
    admin
      .from("affiliate_applications")
      .select("id")
      .eq("requested_code", application.requestedCode)
      .eq("status", "pending")
      .neq("user_id", user.id)
      .maybeSingle(),
  ])
  if (codeTaken || codePending) {
    return NextResponse.json({ error: "That code is taken. Pick another." }, { status: 409 })
  }

  const now = new Date().toISOString()
  const { error } = await admin.from("affiliate_applications").upsert(
    {
      user_id: user.id,
      full_name: application.fullName,
      contact_email: application.contactEmail,
      primary_platform: application.primaryPlatform,
      community_links: application.communityLinks,
      audience_size: application.audienceSize,
      promotion_plan: application.promotionPlan,
      requested_code: application.requestedCode,
      agreed_to_terms_at: now,
      agreed_terms_text: getAffiliateProgramAgreementText(),
      status: "pending",
      review_note: null,
      reviewed_at: null,
      updated_at: now,
    },
    { onConflict: "user_id" }
  )

  if (error) {
    console.error("[affiliate/apply] insert failed:", error.message)
    return NextResponse.json({ error: "Could not send your application" }, { status: 500 })
  }

  return NextResponse.json({ status: "pending" })
}
