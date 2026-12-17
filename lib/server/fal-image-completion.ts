import type { SupabaseClient } from "@supabase/supabase-js"
import { fal } from "@fal-ai/client"
import { createClient } from "@supabase/supabase-js"
import { checkUserHasCredits, deductUserCredits } from "@/lib/credits"
import { syncGenerationResultToPersistedChat } from "@/lib/chat/media-persistence"
import { getAutoStripImageMetadata } from "@/lib/server/auto-strip-image-metadata"
import { notifyGenerationCompleteTelegram } from "@/lib/server/notify-generation-complete"
import { prepareGeneratedImageForStorage } from "@/lib/server/prepare-generated-image-for-storage"
import { configureFal } from "./fal-image"
import { formatFalClientError } from "./fal-client-error"
import { extractFalImageUrls, isFalRequestNotFoundError } from "./fal-output"

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
)

function getExtensionForMimeType(mimeType: string, fallback: string) {
  const normalized = mimeType.toLowerCase()
  if (normalized === "image/jpeg") return "jpg"
  if (normalized === "image/png") return "png"
  if (normalized === "image/webp") return "webp"
  return fallback
}

type PendingFalImageRow = {
  id: string
  user_id: string
  model: string
  prompt: string | null
  aspect_ratio?: string | null
  tool?: string | null
  reference_images_supabase_storage_path?: string[] | null
  chat_message_id?: string | null
  chat_thread_id?: string | null
  chat_tool_call_id?: string | null
  replicate_prediction_id: string | null
  fal_endpoint_id: string | null
  status: string
  type: string
  quoted_credits?: number | null
  character_asset_id?: string | null
}

type CompleteFalImageOptions = {
  /** When true (Fal webhook), skip queue.status and fetch the result directly. */
  fromWebhook?: boolean
  /**
   * Successful Fal webhooks include the model output. Prefer this over queue.result —
   * some partner endpoints return 404 "Request not found" on result fetch even when
   * the job succeeded and Fal history shows HTTP 200.
   */
  webhookPayload?: unknown
}

const REQUEST_NOT_FOUND_GRACE_MS = 15 * 60 * 1000

/**
 * Complete a pending Fal image job using the service role (webhook, cron, agent tools).
 * Idempotent: no-ops when the row is no longer pending.
 */
export async function completeFalPendingImageAdmin(
  predictionId: string,
  options: CompleteFalImageOptions = {},
): Promise<{ status: "pending" | "completed" | "failed"; error?: string }> {
  const { data: generation, error } = await supabaseAdmin
    .from("generations")
    .select(
      "id, user_id, model, prompt, aspect_ratio, tool, reference_images_supabase_storage_path, character_asset_id, chat_message_id, chat_thread_id, chat_tool_call_id, status, replicate_prediction_id, fal_endpoint_id, type, quoted_credits, created_at",
    )
    .eq("replicate_prediction_id", predictionId)
    .eq("type", "image")
    .maybeSingle()

  if (error || !generation) {
    return { status: "pending" }
  }

  const row = generation as PendingFalImageRow & { created_at?: string | null }
  if (row.status !== "pending" || !row.fal_endpoint_id || !row.replicate_prediction_id) {
    return { status: row.status === "completed" ? "completed" : row.status === "failed" ? "failed" : "pending" }
  }
  if (row.fal_endpoint_id.startsWith("wavespeed:")) {
    return { status: "pending" }
  }

  configureFal()
  const endpointId = row.fal_endpoint_id
  const requestId = row.replicate_prediction_id

  let urls = extractFalImageUrls(options.webhookPayload)

  if (urls.length === 0) {
    if (!options.fromWebhook) {
      let queueStatus
      try {
        queueStatus = await fal.queue.status(endpointId, { requestId })
      } catch (e) {
        console.error("[fal-image-completion] queue.status", e)
        return { status: "pending" }
      }

      if (queueStatus.status === "IN_QUEUE" || queueStatus.status === "IN_PROGRESS") {
        return { status: "pending" }
      }

      if (queueStatus.status !== "COMPLETED") {
        await supabaseAdmin
          .from("generations")
          .update({
            status: "failed",
            error_message: `Fal queue status: ${queueStatus.status}`,
            finished_at: new Date().toISOString(),
          })
          .eq("id", row.id)
        await syncGenerationResultToPersistedChat({ predictionId, supabase: supabaseAdmin })
        return { status: "failed", error: "Fal generation failed" }
      }
    }

    try {
      const result = await fal.queue.result(endpointId, { requestId })
      urls = extractFalImageUrls(result.data)
    } catch (e) {
      const msg = formatFalClientError(e)
      if (isFalRequestNotFoundError(msg)) {
        const createdAtMs = row.created_at ? Date.parse(row.created_at) : Number.NaN
        const youngEnough =
          Number.isFinite(createdAtMs) && Date.now() - createdAtMs < REQUEST_NOT_FOUND_GRACE_MS
        if (youngEnough || options.fromWebhook) {
          console.warn(
            "[fal-image-completion] queue.result Request not found; leaving pending",
            { predictionId, endpointId, fromWebhook: Boolean(options.fromWebhook) },
          )
          return { status: "pending" }
        }
      }
      await supabaseAdmin
        .from("generations")
        .update({ status: "failed", error_message: msg, finished_at: new Date().toISOString() })
        .eq("id", row.id)
      await syncGenerationResultToPersistedChat({ predictionId, supabase: supabaseAdmin })
      return { status: "failed", error: msg }
    }
  }

  if (urls.length === 0) {
    await supabaseAdmin
      .from("generations")
      .update({
        status: "failed",
        error_message: "Fal returned no image URLs",
        finished_at: new Date().toISOString(),
      })
      .eq("id", row.id)
    await syncGenerationResultToPersistedChat({ predictionId, supabase: supabaseAdmin })
    return { status: "failed", error: "No image URLs" }
  }

  const modelRow = await supabaseAdmin
    .from("models")
    .select("model_cost")
    .eq("identifier", row.model)
    .eq("type", "image")
    .eq("provider", "fal")
    .order("is_active", { ascending: false })
    .limit(1)
    .maybeSingle()

  const costPerOutput = Math.max(1, Number((modelRow.data as { model_cost?: number } | null)?.model_cost ?? 10) || 10)
  const requiredCredits = Math.max(
    1,
    Number(row.quoted_credits ?? costPerOutput * urls.length) || costPerOutput * urls.length,
  )

  const hasCredits = await checkUserHasCredits(row.user_id, requiredCredits, supabaseAdmin)
  if (!hasCredits) {
    await supabaseAdmin
      .from("generations")
      .update({
        status: "failed",
        error_message: "Insufficient credits when processing Fal result",
        finished_at: new Date().toISOString(),
      })
      .eq("id", row.id)
    await syncGenerationResultToPersistedChat({ predictionId, supabase: supabaseAdmin })
    return { status: "failed", error: "Insufficient credits" }
  }

  const persistedOutputs: { storagePath: string; url: string }[] = []
  const autoStrip = await getAutoStripImageMetadata(supabaseAdmin, row.user_id)

  for (let index = 0; index < urls.length; index++) {
    const outputUrl = urls[index]
    const response = await fetch(outputUrl)
    if (!response.ok) {
      await supabaseAdmin
        .from("generations")
        .update({
          status: "failed",
          error_message: `Failed to download Fal output (${response.status})`,
          finished_at: new Date().toISOString(),
        })
        .eq("id", row.id)
      await syncGenerationResultToPersistedChat({ predictionId, supabase: supabaseAdmin })
      return { status: "failed", error: "Download failed" }
    }
    const downloadedMimeType =
      response.headers.get("content-type")?.split(";")[0]?.trim() || "image/png"
    const downloadedBuffer = Buffer.from(await response.arrayBuffer())
    const prepared = await prepareGeneratedImageForStorage({
      autoStrip,
      buffer: downloadedBuffer,
      mimeType: downloadedMimeType,
      modelIdentifier: row.model,
      remoteUrl: outputUrl,
    })
    const contentType = prepared.mimeType
    const extension = getExtensionForMimeType(contentType, "png")
    const filename =
      urls.length > 1
        ? `${Date.now()}-${Math.random().toString(36).slice(7)}-${index}.${extension}`
        : `${Date.now()}-${Math.random().toString(36).slice(7)}.${extension}`
    const storagePath = `${row.user_id}/image-generations/${filename}`

    const { error: uploadError } = await supabaseAdmin.storage.from("public-bucket").upload(storagePath, prepared.buffer, {
      contentType,
      upsert: false,
    })

    if (uploadError) {
      await supabaseAdmin
        .from("generations")
        .update({
          status: "failed",
          error_message: uploadError.message,
          finished_at: new Date().toISOString(),
        })
        .eq("id", row.id)
      await syncGenerationResultToPersistedChat({ predictionId, supabase: supabaseAdmin })
      return { status: "failed", error: "Upload failed" }
    }

    const { data: urlData } = supabaseAdmin.storage.from("public-bucket").getPublicUrl(storagePath)
    persistedOutputs.push({ storagePath, url: urlData.publicUrl })
  }

  const completedAt = new Date().toISOString()
  await supabaseAdmin
    .from("generations")
    .update({
      supabase_storage_path: persistedOutputs[0]?.storagePath ?? null,
      status: "completed",
      error_message: null,
      finished_at: completedAt,
      character_asset_id: row.character_asset_id ?? null,
    })
    .eq("id", row.id)

  const referenceImagePaths = row.reference_images_supabase_storage_path ?? []
  if (persistedOutputs.length > 1) {
    const extraRows = persistedOutputs.slice(1).map((persistedOutput) => ({
      user_id: row.user_id,
      prompt: row.prompt,
      supabase_storage_path: persistedOutput.storagePath,
      reference_images_supabase_storage_path: referenceImagePaths.length > 0 ? referenceImagePaths : null,
      aspect_ratio: row.aspect_ratio ?? null,
      chat_message_id: row.chat_message_id ?? null,
      chat_thread_id: row.chat_thread_id ?? null,
      chat_tool_call_id: row.chat_tool_call_id ?? null,
      model: row.model,
      type: "image",
      is_public: true,
      tool: row.tool ?? null,
      status: "completed",
      replicate_prediction_id: predictionId,
      finished_at: completedAt,
      character_asset_id: row.character_asset_id ?? null,
    }))
    await supabaseAdmin.from("generations").insert(extraRows)
  }

  await syncGenerationResultToPersistedChat({ predictionId, supabase: supabaseAdmin })
  await deductUserCredits(row.user_id, requiredCredits, supabaseAdmin)

  void notifyGenerationCompleteTelegram(supabaseAdmin, {
    userId: row.user_id,
    generationId: row.id,
  })

  return { status: "completed" }
}

/**
 * User-scoped completion for agent tools / slideshow resolver (not status polling).
 */
export async function tryCompleteFalPendingImage(
  supabaseUser: SupabaseClient,
  userId: string,
  predictionId: string,
): Promise<{ status: "pending" | "completed" | "failed"; error?: string }> {
  const { data: generation, error } = await supabaseUser
    .from("generations")
    .select("id, status")
    .eq("replicate_prediction_id", predictionId)
    .eq("user_id", userId)
    .eq("type", "image")
    .maybeSingle()

  if (error || !generation || generation.status !== "pending") {
    return { status: generation?.status === "completed" ? "completed" : generation?.status === "failed" ? "failed" : "pending" }
  }

  return completeFalPendingImageAdmin(predictionId)
}

export async function markFalImageWebhookFailed(predictionId: string, errorMessage: string) {
  const { data: generation } = await supabaseAdmin
    .from("generations")
    .select("id, status")
    .eq("replicate_prediction_id", predictionId)
    .eq("type", "image")
    .eq("status", "pending")
    .maybeSingle()

  if (!generation) {
    return
  }

  await supabaseAdmin
    .from("generations")
    .update({
      status: "failed",
      error_message: errorMessage,
      finished_at: new Date().toISOString(),
    })
    .eq("id", generation.id)
  await syncGenerationResultToPersistedChat({ predictionId, supabase: supabaseAdmin })
}
