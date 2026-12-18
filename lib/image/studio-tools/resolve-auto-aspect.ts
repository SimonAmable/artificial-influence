import type { ImageUpload } from "@/components/shared/upload/photo-upload"
import {
  AUTO_ASPECT_RATIO,
  isAutoAspectRatio,
  snapToSupportedAspectRatio,
} from "./aspect-ratio"
import type { DualReferenceSwapToolState, ImageStudioToolDefinition } from "./types"

function measureImage(image: ImageUpload): Promise<{ width: number; height: number } | null> {
  const src = image.file ? URL.createObjectURL(image.file) : image.url
  if (!src) return Promise.resolve(null)
  const revoke = image.file ? () => URL.revokeObjectURL(src) : () => undefined

  return new Promise((resolve) => {
    const el = new Image()
    const timer = window.setTimeout(() => {
      revoke()
      resolve(null)
    }, 8000)
    el.onload = () => {
      window.clearTimeout(timer)
      revoke()
      resolve({ width: el.naturalWidth, height: el.naturalHeight })
    }
    el.onerror = () => {
      window.clearTimeout(timer)
      revoke()
      resolve(null)
    }
    el.src = src
  })
}

/**
 * "Auto" must not depend on which image a model happens to treat as first. Resolve it ourselves from the
 * image the tool says the output should follow, so every model (and fallback) gets the same explicit ratio.
 */
export async function resolveStudioToolAspectRatio(
  tool: ImageStudioToolDefinition,
  state: DualReferenceSwapToolState,
): Promise<string> {
  if (!isAutoAspectRatio(state.aspectRatio)) return state.aspectRatio as string
  const follow = tool.aspectFollows === "source" ? state.sourceImage : state.sceneImage
  if (!follow) return AUTO_ASPECT_RATIO
  const size = await measureImage(follow)
  if (!size) return AUTO_ASPECT_RATIO
  return snapToSupportedAspectRatio(size.width, size.height) ?? AUTO_ASPECT_RATIO
}
