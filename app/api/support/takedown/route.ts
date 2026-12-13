import { createHmac } from "node:crypto"
import { after, NextResponse } from "next/server"
import { z } from "zod"

import { requirePresenceProductResponse } from "@/lib/product/require-presence"
import { triageTakedownWithJev } from "@/lib/server/jev-takedown-triage"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { takedownCategories } from "@/lib/support/takedown-categories"

const reportSchema = z.object({
  email: z.string().trim().email().max(254),
  reference: z.string().trim().min(3).max(1024),
  category: z.enum(Object.keys(takedownCategories) as [keyof typeof takedownCategories]),
  details: z.string().trim().min(15).max(2000),
  website: z.literal("").optional(),
})

export async function POST(request: Request) {
  const blocked = requirePresenceProductResponse()
  if (blocked) return blocked

  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Open the report form in Presence Studio to submit it." }, { status: 403 })
  }

  const failure = "We couldn’t save your report. Try again or contact support by email."
  const service = createServiceRoleClient()
  const secret = process.env.TAKEDOWN_RATE_LIMIT_SECRET?.trim() || process.env.FANVUE_OAUTH_CLIENT_SECRET?.trim()
  if (!service || !secret) return NextResponse.json({ error: failure }, { status: 503 })

  let payload: unknown
  try {
    const body = await request.text()
    if (body.length > 8192) return NextResponse.json({ error: "The report is too long." }, { status: 413 })
    payload = JSON.parse(body)
  } catch {
    return NextResponse.json({ error: "Check your report and try again." }, { status: 400 })
  }

  const result = reportSchema.safeParse(payload)
  if (!result.success) return NextResponse.json({ error: "Enter a valid reply email, a link or content ID, and at least 15 characters about the issue." }, { status: 400 })

  const { email, reference, category, details } = result.data
  const sender = email.toLowerCase()
  const clientAddress = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || sender
  const fingerprint = createHmac("sha256", secret).update(`takedown:${clientAddress}`).digest("hex")
  const { data: reportId, error } = await service.rpc("submit_presence_takedown_report", {
    reporter: sender,
    fingerprint,
    reference,
    reason: category,
    description: details,
  })
  if (error) return NextResponse.json({ error: failure }, { status: 503 })
  if (!reportId) return NextResponse.json({ error: "Too many reports were sent recently. Try again later or contact support by email." }, { status: 429 })

  after(async () => {
    const probability = await triageTakedownWithJev(category, details)
    if (probability === null) return
    const { error: triageError } = await service.from("presence_takedown_reports")
      .update({ jev_escalation_probability: probability, ...(probability >= 0.5 ? { priority: "urgent" } : {}) })
      .eq("id", reportId)
      .is("reviewed_at", null)
    if (triageError) console.error("[takedown] Could not save triage result")
  })

  return NextResponse.json({ reportId }, { status: 201 })
}
