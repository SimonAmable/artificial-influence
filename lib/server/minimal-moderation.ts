import { hasUnicanMediaTools } from "@/lib/product/media-tools"

export function preserveProviderSafety(input: Record<string, unknown>): Record<string, unknown> {
  if (hasUnicanMediaTools) return input
  delete input.disable_safety_checker
  delete input.disable_safety_filter
  delete input.safety_tolerance
  delete input.safety_filter_level
  if (input.enable_safety_checker === false) input.enable_safety_checker = true
  if (input.moderation === "low") input.moderation = "auto"
  return input
}

const REPLICATE_IMAGE_DISABLE_SAFETY_CHECKER_MODELS = new Set([
  "black-forest-labs/flux-2-dev",
  "qwen/qwen-image-edit-plus-lora",
])

export function applyMinimalReplicateImageModeration(
  modelIdentifier: string,
  input: Record<string, unknown>,
): Record<string, unknown> {
  if (!hasUnicanMediaTools) return preserveProviderSafety(input)
  if (REPLICATE_IMAGE_DISABLE_SAFETY_CHECKER_MODELS.has(modelIdentifier)) {
    input.disable_safety_checker = true
  }

  if (modelIdentifier === "google/nano-banana-pro") {
    input.safety_filter_level = "block_only_high"
  }

  if (
    modelIdentifier === "openai/gpt-image-1.5" ||
    modelIdentifier === "openai/gpt-image-2"
  ) {
    input.moderation = "low"
  }

  return input
}

export function applyMinimalReplicateVideoModeration(
  modelIdentifier: string,
  input: Record<string, unknown>,
): Record<string, unknown> {
  if (!hasUnicanMediaTools) return preserveProviderSafety(input)
  if (modelIdentifier === "prunaai/p-video" || modelIdentifier === "prunaai/p-video-2") {
    input.disable_safety_filter = true
  }

  return input
}
