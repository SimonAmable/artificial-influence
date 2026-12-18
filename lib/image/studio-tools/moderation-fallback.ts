import { IMAGE_STUDIO_TOOLS } from "@/lib/image/studio-tools/registry"
import { isContentModerationMessage } from "@/lib/generate-image-client"

/** Moderation rescue ladder for proprietary studio tools. */
export const STUDIO_IMAGE_FALLBACK_CHAIN = [
  "openai/gpt-image-2.6/sunburst",
  "google/nano-banana-2.1",
  "wavespeed-ai/qwen-image-2.1",
] as const

export type StudioImageFallbackModelId = (typeof STUDIO_IMAGE_FALLBACK_CHAIN)[number]

export type StudioToolImageFallbackMetadata = {
  deliveredModel: StudioImageFallbackModelId
  fallbackReason?: "content_moderation"
  fallbackUsed: boolean
  requestedModel: StudioImageFallbackModelId
}

export function isStudioImageToolTag(tool: string | null | undefined): boolean {
  if (!tool) return false
  return IMAGE_STUDIO_TOOLS.some((entry) => entry.historyToolTag === tool)
}

export function isStudioImageFallbackModel(
  model: string,
): model is StudioImageFallbackModelId {
  return (STUDIO_IMAGE_FALLBACK_CHAIN as readonly string[]).includes(model)
}

export function isModerationGenerationFailure(error: unknown): boolean {
  if (error instanceof Error) {
    return isContentModerationMessage(error.message)
  }
  return isContentModerationMessage(String(error))
}

export function getStudioToolFalQualityParams(
  model: StudioImageFallbackModelId,
): Record<string, unknown> {
  switch (model) {
    case "google/nano-banana-2.1":
      return { resolutionPreset: "1K" }
    case "openai/gpt-image-2.6/sunburst":
      return { quality: "low" as const }
    case "wavespeed-ai/qwen-image-2.1":
      return { resolution: "1k" }
    default: {
      const _exhaustive: never = model
      return _exhaustive
    }
  }
}
