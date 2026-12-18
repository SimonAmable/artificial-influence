/** Output size for the custom workflow tools: 1K = as generated, 4K = auto-upscaled to ~4MP. */
export type StudioToolOutputTier = "1k" | "4k"

/** 1 credit = 1 cent. */
export const STUDIO_TOOL_CREDITS: Record<StudioToolOutputTier, number> = {
  "1k": 5,
  "4k": 10,
}

export const DEFAULT_STUDIO_TOOL_OUTPUT_TIER: StudioToolOutputTier = "4k"

export const STUDIO_TOOL_OUTPUT_TIERS: readonly StudioToolOutputTier[] = ["1k", "4k"]

export function parseStudioToolOutputTier(value: unknown): StudioToolOutputTier {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : ""
  return raw === "1k" || raw === "4k" ? raw : DEFAULT_STUDIO_TOOL_OUTPUT_TIER
}

export function getStudioToolCredits(tier: StudioToolOutputTier): number {
  return STUDIO_TOOL_CREDITS[tier]
}
