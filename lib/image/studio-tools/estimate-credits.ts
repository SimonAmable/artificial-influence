import {
  DEFAULT_STUDIO_TOOL_OUTPUT_TIER,
  getStudioToolCredits,
  type StudioToolOutputTier,
} from "./pricing.ts"

/** Flat quote for a custom workflow tool: 5 credits at 1K, 10 credits at 4K, whichever model delivers. */
export function estimateStudioToolCredits(input?: {
  outputTier?: StudioToolOutputTier
  outputCount?: number
}): number {
  const tier = input?.outputTier ?? DEFAULT_STUDIO_TOOL_OUTPUT_TIER
  return getStudioToolCredits(tier) * Math.max(1, input?.outputCount ?? 1)
}
