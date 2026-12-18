/** Ratios every studio-tool model (GPT Image, Nano Banana, Qwen) accepts. */
const SNAP_RATIOS: ReadonlyArray<readonly [string, number]> = [
  ["9:16", 9 / 16],
  ["2:3", 2 / 3],
  ["3:4", 3 / 4],
  ["4:5", 4 / 5],
  ["1:1", 1],
  ["5:4", 5 / 4],
  ["4:3", 4 / 3],
  ["3:2", 3 / 2],
  ["16:9", 16 / 9],
]

export const AUTO_ASPECT_RATIO = "match_input_image"

export function isAutoAspectRatio(value: string | null | undefined): boolean {
  return !value || value === AUTO_ASPECT_RATIO || value === "auto"
}

/** Closest supported ratio to a pixel size (compared on a log scale so 16:9 vs 9:16 are symmetric). */
export function snapToSupportedAspectRatio(width: number, height: number): string | null {
  if (!(width > 0) || !(height > 0)) return null
  const target = Math.log(width / height)
  let best = SNAP_RATIOS[0]!
  let bestDelta = Number.POSITIVE_INFINITY
  for (const entry of SNAP_RATIOS) {
    const delta = Math.abs(Math.log(entry[1]) - target)
    if (delta < bestDelta) {
      best = entry
      bestDelta = delta
    }
  }
  return best[0]
}
