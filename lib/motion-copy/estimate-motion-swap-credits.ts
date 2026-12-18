import { estimateStudioToolCredits } from "@/lib/image/studio-tools/estimate-credits"
import type { MotionCopyActiveSwapMode } from "@/lib/motion-copy/swap-mode"

/** Client-side quote for the swap still used before Motion Copy (same flat price for both swap modes). */
export function estimateMotionSwapCredits(_mode: MotionCopyActiveSwapMode): number {
  return estimateStudioToolCredits()
}

/** @deprecated Use estimateMotionSwapCredits */
export function estimateCharacterSwapCredits(): number {
  return estimateMotionSwapCredits("character_swap")
}
