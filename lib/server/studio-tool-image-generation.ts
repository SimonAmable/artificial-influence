import "server-only"

import { fal } from "@fal-ai/client"
import { hasUnicanMediaTools } from "@/lib/product/media-tools"
import {
  getStudioToolFalQualityParams,
  isModerationGenerationFailure,
  STUDIO_IMAGE_FALLBACK_CHAIN,
  type StudioImageFallbackModelId,
  type StudioToolImageFallbackMetadata,
} from "@/lib/image/studio-tools/moderation-fallback"
import { formatFalClientError } from "@/lib/server/fal-client-error"
import { buildQwenImage21WaveSpeedRequest } from "@/lib/server/wavespeed-qwen-image-21-request"
import {
  fetchWaveSpeedPrediction,
  submitWaveSpeedPrediction,
} from "@/lib/server/wavespeed-video"
import {
  buildFalImageRequest,
  configureFal,
  submitFalImageQueue,
} from "@/lib/server/fal-image"

export {
  getStudioToolFalQualityParams,
  isModerationGenerationFailure,
  isStudioImageToolTag,
  STUDIO_IMAGE_FALLBACK_CHAIN,
  type StudioImageFallbackModelId,
  type StudioToolImageFallbackMetadata,
} from "@/lib/image/studio-tools/moderation-fallback"

/** Qwen head-swap LoRA used when Face Swap falls through to Qwen Image 2.1 on WaveSpeed. */
export const FACE_SWAP_QWEN_LORA_URL =
  "https://huggingface.co/datasets/Lab67/models/resolve/main/bfs_head_v1.1_qwen_2.1.safetensors"

/** <image1> = target scene (kept), <image2> = identity source (head transferred). */
export const FACE_SWAP_QWEN_PROMPT =
  "head_swap: start with <image1> as the base image, keeping its lighting, environment, and background. " +
  "remove the head from <image1> completely and replace it with the head from <image2>, " +
  "strictly preserving the hair, eye color, nose structure from <image2>. " +
  "copy the direction of the eye, head rotation, micro expressions from <image1>, high quality, sharp details, 4k"

const WAVESPEED_QWEN_MODEL = "wavespeed-ai/qwen-image-2.1"
const WAVESPEED_POLL_INTERVAL_MS = 2000
const WAVESPEED_MAX_WAIT_MS = 5 * 60 * 1000
const WAVESPEED_PENDING = new Set(["", "created", "processing", "pending", "queued"])

const FAL_POLL_INTERVAL_MS = 2000
const FAL_MAX_WAIT_MS = 5 * 60 * 1000

export type StudioToolImageGenerationResult = StudioToolImageFallbackMetadata & {
  imageUrl: string
}

function sleep(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function extractFalImageUrls(data: unknown): string[] {
  if (!data || typeof data !== "object") return []
  const images = (data as { images?: Array<{ url?: string }> }).images ?? []
  return images
    .map((image) => (typeof image?.url === "string" ? image.url : null))
    .filter((url): url is string => Boolean(url))
}

async function waitForFalImageUrl(endpointId: string, requestId: string): Promise<string> {
  configureFal()
  const startedAt = Date.now()

  while (Date.now() - startedAt < FAL_MAX_WAIT_MS) {
    const queueStatus = await fal.queue.status(endpointId, { requestId })
    const status = queueStatus.status as string

    if (status === "IN_QUEUE" || status === "IN_PROGRESS") {
      await sleep(FAL_POLL_INTERVAL_MS)
      continue
    }

    if (status !== "COMPLETED") {
      try {
        await fal.queue.result(endpointId, { requestId })
      } catch (error) {
        throw new Error(formatFalClientError(error))
      }
      throw new Error(`Fal generation failed with status: ${status}`)
    }

    const result = await fal.queue.result(endpointId, { requestId })
    const urls = extractFalImageUrls(result.data)
    if (urls.length === 0) {
      throw new Error("Fal generation returned no image URLs")
    }
    return urls[0]!
  }

  throw new Error("Fal generation timed out")
}

async function generateFalImageUrl(options: {
  aspectRatio: string
  model: Exclude<StudioImageFallbackModelId, typeof WAVESPEED_QWEN_MODEL>
  prompt: string
  referenceImageUrls: string[]
}): Promise<string> {
  const qualityParams = getStudioToolFalQualityParams(options.model)
  const falRequest = buildFalImageRequest({
    aspectRatio: options.aspectRatio,
    enableSafetyChecker: false,
    modelIdentifier: options.model,
    numImages: 1,
    outputFormat: "png",
    prompt: options.prompt,
    referenceImageUrls: options.referenceImageUrls,
    ...qualityParams,
  })

  const { endpointId, requestId } = await submitFalImageQueue(
    falRequest.endpointId,
    falRequest.input,
  )

  try {
    return await waitForFalImageUrl(endpointId, requestId)
  } catch (error) {
    throw new Error(formatFalClientError(error))
  }
}

function firstWaveSpeedOutputUrl(outputs: unknown): string | null {
  if (!Array.isArray(outputs)) return null
  for (const item of outputs) {
    if (typeof item === "string" && item.trim()) return item.trim()
    if (item && typeof item === "object" && "url" in item && typeof item.url === "string" && item.url.trim()) {
      return item.url.trim()
    }
  }
  return null
}

async function generateWaveSpeedQwenImageUrl(options: {
  aspectRatio: string
  prompt: string
  referenceImageUrls: string[]
  tool: string | null
}): Promise<string> {
  const isFaceSwap = options.tool === "face_swap"
  // Face Swap sends [identity source, target scene]; the head-swap LoRA expects [scene, source].
  const referenceImageUrls =
    isFaceSwap && options.referenceImageUrls.length >= 2
      ? [options.referenceImageUrls[1]!, options.referenceImageUrls[0]!, ...options.referenceImageUrls.slice(2)]
      : options.referenceImageUrls

  const request = buildQwenImage21WaveSpeedRequest({
    prompt: isFaceSwap ? FACE_SWAP_QWEN_PROMPT : options.prompt,
    referenceImageUrls,
    aspectRatio: options.aspectRatio,
    resolution: "2k",
    outputFormat: "png",
    seed: null,
    loras: isFaceSwap ? [{ path: FACE_SWAP_QWEN_LORA_URL, scale: 1 }] : null,
  })
  const predictionId = await submitWaveSpeedPrediction(request.endpoint, request.input)
  const startedAt = Date.now()

  while (Date.now() - startedAt < WAVESPEED_MAX_WAIT_MS) {
    const result = await fetchWaveSpeedPrediction(predictionId)
    const status = result.status.toLowerCase()
    if (status === "completed") {
      const url = firstWaveSpeedOutputUrl(result.outputs)
      if (!url) throw new Error("WaveSpeed generation returned no image URLs")
      return url
    }
    if (!WAVESPEED_PENDING.has(status)) {
      throw new Error(result.error ?? `WaveSpeed generation failed with status: ${status}`)
    }
    await sleep(WAVESPEED_POLL_INTERVAL_MS)
  }
  throw new Error("WaveSpeed generation timed out")
}

export async function generateStudioToolImageWithFallback(options: {
  aspectRatio: string
  prompt: string
  referenceImageUrls: string[]
  tool?: string | null
}): Promise<StudioToolImageGenerationResult> {
  const requestedModel = STUDIO_IMAGE_FALLBACK_CHAIN[0]
  let lastError: Error | undefined

  for (const model of STUDIO_IMAGE_FALLBACK_CHAIN) {
    try {
      const imageUrl =
        model === WAVESPEED_QWEN_MODEL
          ? await generateWaveSpeedQwenImageUrl({
              aspectRatio: options.aspectRatio,
              prompt: options.prompt,
              referenceImageUrls: options.referenceImageUrls,
              tool: options.tool ?? null,
            })
          : await generateFalImageUrl({
              aspectRatio: options.aspectRatio,
              model: model as Exclude<StudioImageFallbackModelId, typeof WAVESPEED_QWEN_MODEL>,
              prompt: options.prompt,
              referenceImageUrls: options.referenceImageUrls,
            })

      return {
        imageUrl,
        deliveredModel: model,
        requestedModel,
        fallbackUsed: model !== requestedModel,
        ...(model !== requestedModel ? { fallbackReason: "content_moderation" as const } : {}),
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const wrapped = error instanceof Error ? error : new Error(message)
      if (!hasUnicanMediaTools || !isModerationGenerationFailure(wrapped)) {
        throw wrapped
      }
      lastError = wrapped
    }
  }

  throw lastError ?? new Error("Image generation failed due to content moderation.")
}
