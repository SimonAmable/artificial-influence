import { ApiError } from "@fal-ai/client"
import { formatFalClientError } from "@/lib/server/fal-client-error"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

/**
 * Failures at submission time (the provider refused the request before a
 * generations row existed) are written to public.generation_failures here.
 * Failures after a job was accepted are copied there by a database trigger
 * when generations.status becomes 'failed'
 * (supabase/migrations/20261218020000_generation_failures.sql).
 */

const RECORDED = Symbol.for("generation-failure-recorded")

export type GenerationFailureInput = {
  error: unknown
  stage?: "submit" | "provider"
  provider?: string | null
  model?: string | null
  generationType?: "image" | "video" | "audio" | null
  userId?: string | null
  providerRequestId?: string | null
  metadata?: Record<string, unknown>
}

export function getErrorHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null
  const candidate = error as {
    status?: unknown
    statusCode?: unknown
    response?: { status?: unknown }
  }
  for (const value of [candidate.status, candidate.statusCode, candidate.response?.status]) {
    if (typeof value === "number" && value >= 100 && value < 600) return value
  }
  return null
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return formatFalClientError(error)
  if (error instanceof Error) return error.message
  if (typeof error === "string") return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

export function wasGenerationFailureRecorded(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && (error as Record<symbol, unknown>)[RECORDED])
}

function markRecorded(error: unknown) {
  if (error && typeof error === "object") {
    try {
      Object.defineProperty(error, RECORDED, { value: true, enumerable: false })
    } catch {
      // frozen error object: worst case it is recorded twice
    }
  }
}

/**
 * Write one failure row. Never throws, and skips errors already recorded
 * deeper in the stack, so callers can use it in any catch block.
 */
export async function recordGenerationFailure(input: GenerationFailureInput): Promise<void> {
  if (wasGenerationFailureRecorded(input.error)) return
  markRecorded(input.error)

  try {
    const supabase = createServiceRoleClient()
    if (!supabase) return

    const { error } = await supabase.from("generation_failures").insert({
      stage: input.stage ?? "submit",
      provider: input.provider ?? null,
      model: input.model ?? null,
      generation_type: input.generationType ?? null,
      user_id: input.userId ?? null,
      error_message: errorMessage(input.error).slice(0, 4000),
      http_status: getErrorHttpStatus(input.error),
      provider_request_id: input.providerRequestId ?? null,
      metadata: input.metadata ?? {},
    })
    if (error) {
      console.error("[generation-failures] insert failed:", error.message)
    }
  } catch (e) {
    console.error("[generation-failures] insert threw:", e)
  }
}
