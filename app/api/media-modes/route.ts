import { enhancePrompt } from "@/lib/prompt-enhancement"
import { fal } from "@fal-ai/client"
import type { NextRequest } from "next/server"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { getAuthenticatedRequestContext } from "@/lib/server/request-auth"
import {
  reserveUserCredits,
  captureCreditReservation,
  releaseCreditReservation,
} from "@/lib/credit-reservations"
import { modes, validate, quote } from "@/lib/media-modes"
import { DEFAULT_UPLOAD_BUCKET } from "@/lib/uploads/shared"
import {
  storeStudioResults,
  type StudioMetadata,
} from "@/lib/server/store-studio-results"

export const maxDuration = 120
type Admin = NonNullable<ReturnType<typeof createServiceRoleClient>>
const fail = (error: string, status = 400) =>
  Response.json({ error }, { status })
const columns = "user_id,idempotency_key,created_at,status,metadata,amount"
type Job = {
  user_id: string
  idempotency_key: string
  created_at: string
  status: string
  metadata: StudioMetadata
  amount: number
}

function outputs(value: unknown, urls = new Set<string>()) {
  if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      if (key === "url" && typeof item === "string" && /^https:\/\//.test(item))
        urls.add(item)
      else outputs(item, urls)
    }
  }
  return [...urls]
}
async function settle(db: Admin, job: Job) {
  const { metadata, idempotency_key: key } = job
  if (job.status !== "reserved") return job
  const { endpoint, requestId } = metadata
  const expired = Date.now() - Date.parse(job.created_at) > 86400000
  async function refund() {
    await releaseCreditReservation(db, key)
    return { ...job, status: "released" }
  }
  if (!metadata.urls?.length) {
    if (!requestId) return expired ? refund() : job
    try {
      const state = await fal.queue.status(endpoint, { requestId })
      if (state.status === "COMPLETED" && "error" in state && state.error)
        return refund()
      if (state.status !== "COMPLETED") return expired ? refund() : job
      const result = await fal.queue.result(endpoint, { requestId })
      metadata.urls = outputs(result.data)
      if (!metadata.urls.length) return refund()
    } catch (error) {
      const code = (error as { status?: number }).status
      if (expired || code === 422 || code === 400) return refund()
      return job
    }
    try {
      Object.assign(metadata, await storeStudioResults(db, job))
    } catch (error) {
      console.error(
        "Studio output storage failed",
        key,
        (error as Error).message,
      )
      return expired ? refund() : job
    }
    const { error } = await db
      .from("credit_reservations")
      .update({ metadata })
      .eq("idempotency_key", key)
    if (error) throw error
  }
  await captureCreditReservation(db, key)
  return { ...job, status: "captured" }
}
export async function GET(req: NextRequest) {
  const db = createServiceRoleClient()
  if (!db || !process.env.FAL_KEY) return fail("Generation unavailable.", 503)
  fal.config({ credentials: process.env.FAL_KEY })
  const cron =
    process.env.CRON_SECRET &&
    req.headers.get("authorization") === "Bearer " + process.env.CRON_SECRET
  const query = db
    .from("credit_reservations")
    .select(columns)
    .like("idempotency_key", "media:%")
  if (cron) {
    const { data, error } = await query
      .eq("status", "reserved")
      .lt("created_at", new Date(Date.now() - 120000).toISOString())
      .order("created_at")
      .limit(20)
    if (error) return fail("Queue unavailable.", 503)
    for (const job of data) await settle(db, job)
    return Response.json({ checked: data.length })
  }
  const {
    user,
    error: authError,
    mcpAuth,
  } = await getAuthenticatedRequestContext(req)
  if (authError || !user || mcpAuth) return fail("Sign in to see results.", 401)
  const requested = req.nextUrl.searchParams.get("id")
  if (requested) query.eq("idempotency_key", requested)
  const { data, error } = await query
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20)
  if (error) return fail("History unavailable.", 503)
  const jobs = []
  for (const row of data) {
    const job = await settle(db, row)
    jobs.push({
      id: job.idempotency_key,
      mode: job.metadata.endpoint,
      status: job.status,
      credits: job.amount,
      outputs: job.status === "captured" ? job.metadata.outputs : [],
      urls: job.status === "captured" ? job.metadata.urls : [],
      date: job.created_at,
    })
  }
  return Response.json(
    { jobs },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
export async function POST(req: NextRequest) {
  const { user, error, mcpAuth } = await getAuthenticatedRequestContext(req)
  if (error || !user || mcpAuth) return fail("Sign in to generate.", 401)
  const db = createServiceRoleClient()
  if (!db || !process.env.FAL_KEY) return fail("Generation unavailable.", 503)
  const body = await req.json().catch(() => null)
  const mode = modes.find((m) => m.id === body?.mode)
  if (!mode || !body.input || typeof body.input !== "object")
    return fail("Choose a mode.")
  const prefix = db.storage
    .from(DEFAULT_UPLOAD_BUCKET)
    .getPublicUrl(user.id + "/user-uploads/").data.publicUrl
  let input
  try {
    input = validate(mode, body.input, prefix)
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Check your settings.")
  }
  const amount = quote(mode, input)
  if (!Number.isSafeInteger(amount) || amount < 1)
    return fail("Check your settings.")
  const key = "media:" + crypto.randomUUID()
  const paths = (pattern: RegExp) =>
    Object.entries(input)
      .filter(([key]) => pattern.test(key))
      .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
      .map((url) => String(url).slice(prefix.indexOf("/" + user.id + "/") + 1))
  const metadata: StudioMetadata = {
    endpoint: mode.id,
    prompt: String(input.prompt ?? input.text ?? ""),
    aspect: String(input.aspect_ratio ?? ""),
    references: paths(/image_urls?$/),
    videos: paths(/video_urls?$/),
  }
  const reservation = await reserveUserCredits(db, {
    userId: user.id,
    amount,
    idempotencyKey: key,
    metadata,
  })
  if (reservation.status !== "reserved")
    return fail("Insufficient credits.", 402)
  try {
    fal.config({ credentials: process.env.FAL_KEY })
    if (
      mode.kind === "image" &&
      body.enhance === true &&
      typeof input.prompt === "string" &&
      input.prompt
    ) {
      input.prompt = await enhancePrompt(input.prompt, "generate").catch(
        () => input.prompt,
      )
    }
    const { request_id: requestId } = await fal.queue.submit(mode.id, { input })
    if (!requestId) throw new Error("No request ID")
    const saved = await db
      .from("credit_reservations")
      .update({ metadata: { ...metadata, requestId } })
      .eq("idempotency_key", key)
    if (saved.error) throw saved.error
    return Response.json({ id: key, credits: amount })
  } catch {
    await releaseCreditReservation(db, key)
    return fail("Could not start generation. Credits returned.", 502)
  }
}
