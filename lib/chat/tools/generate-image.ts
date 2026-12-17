import { generateImage } from "ai"
import { xai } from "@ai-sdk/xai"
import Replicate from "replicate"
import { tool } from "ai"
import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"
import { inferStoragePathFromUrl } from "@/lib/assets/library"
import {
  absolutizeAssetUrl,
  resolveAssetAccessUrl,
} from "@/lib/assets/resolve-asset-access-url"
import { extractStorageObjectRef } from "@/lib/uploads/storage-ref"
import { DEFAULT_UPLOAD_BUCKET, type UploadBucket } from "@/lib/uploads/shared"
import { checkUserHasCredits } from "@/lib/credits"
import {
  buildImagePricingParameters,
  resolveGenerationPricingQuote,
} from "@/lib/generation-pricing"
import { enhancePrompt, enhancePromptForJSONModels } from "@/lib/prompt-enhancement"
import {
  persistGeneratedBase64Images,
  runReplicatePollingImageGeneration,
} from "@/lib/server/replicate-image-generation"
import {
  buildFalImageRequest,
  isSupportedFalImageModel,
  submitFalImageQueue,
} from "@/lib/server/fal-image"
import { buildQwenImage21WaveSpeedRequest } from "@/lib/server/wavespeed-qwen-image-21-request"
import { submitWaveSpeedPrediction } from "@/lib/server/wavespeed-video"
import { wavespeedStoredEndpoint } from "@/lib/server/wavespeed-wan30-request"
import {
  buildReplicateGptImage2Input,
  isReplicateGptImage2Model,
} from "@/lib/server/replicate-gpt-image"
import {
  buildReplicateQwenImageEditPlusInput,
  isQwenImageEditPlusLoraModel,
} from "@/lib/server/replicate-qwen-image-edit-plus"
import {
  callXaiImageEdits,
  shouldUseDirectXaiImageEdits,
} from "@/lib/server/xai-image-edits"
import { resolveXaiAspectRatio } from "@/lib/server/xai-aspect-ratio"
import { DEFAULT_IMAGE_MODEL_IDENTIFIER } from "@/lib/constants/models"
import {
  isGrokImage2Identifier,
  normalizeGrokImage2Quality,
  normalizeGrokImage2Resolution,
} from "@/lib/grok-image-2"
import {
  aspectRatioToDimensions,
  buildReplicateReferenceImageInput,
  modelUsesDimensions,
  parseReplicateInputDefaults,
} from "@/lib/utils/model-parameters"
import { validateExternalReferenceUrl } from "@/lib/server/external-reference-url"
import { applyMinimalReplicateImageModeration } from "@/lib/server/minimal-moderation"
import type {
  AvailableChatImageReference,
  ChatImageReference,
} from "@/lib/chat/tools/image-reference-types"
import { mediaIdStringSchema } from "@/lib/chat/media-id"
import { resolveToolImageReferences } from "@/lib/chat/resolve-tool-references"
import { studioBoardFieldsForIndex } from "@/lib/studio/form-data"
import type { StudioBoardFields } from "@/lib/studio/types"

const DEFAULT_IMAGE_MODEL = DEFAULT_IMAGE_MODEL_IDENTIFIER
const MAX_REFERENCE_IMAGES = 4
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024
const JSON_SUPPORTED_MODELS = new Set([
  "google/nano-banana",
  "google/nano-banana-pro",
  "google/nano-banana-2",
  "google/nano-banana-2-lite",
  "bytedance/seedream-4.5",
])

interface CreateGenerateImageToolOptions {
  availableReferences: AvailableChatImageReference[]
  requireApproval?: boolean
  supabase: SupabaseClient
  threadId?: string
  userId: string
  studioBoardFields?: StudioBoardFields | null
}

interface StoredAsset {
  id?: string
  category?: string
  mimeType: string
  storagePath: string | null
  bucket: UploadBucket | null
  url: string
}

function buildReferenceFilename({
  fallbackStem,
  mimeType,
  source,
}: {
  fallbackStem: string
  mimeType: string
  source?: string | null
}) {
  const extension = getFileExtension(mimeType)

  if (!source) {
    return `${fallbackStem}.${extension}`
  }

  const normalizedSource = source.split("?")[0]?.replace(/\/+$/, "") ?? ""
  const sourceName = normalizedSource.split("/").pop()

  if (!sourceName) {
    return `${fallbackStem}.${extension}`
  }

  if (sourceName.includes(".")) {
    return sourceName
  }

  return `${sourceName}.${extension}`
}

function getFileExtension(mimeType: string, fallback = "png") {
  const normalized = mimeType.toLowerCase()

  if (normalized === "image/jpeg") return "jpg"
  if (normalized === "image/png") return "png"
  if (normalized === "image/webp") return "webp"
  if (normalized === "image/gif") return "gif"
  if (normalized === "image/avif") return "avif"
  if (normalized === "image/svg+xml") return "svg"

  return fallback
}

function sanitizeFileStem(value: string | undefined, fallback: string) {
  const cleaned = value?.replace(/\.[^.]+$/, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "")
  return cleaned && cleaned.length > 0 ? cleaned.toLowerCase() : fallback
}

function parseDataUrl(dataUrl: string) {
  const match = dataUrl.match(/^data:(.+?);base64,(.+)$/)

  if (!match) {
    throw new Error("Only base64 data URLs are supported for chat image references.")
  }

  const [, mimeType, base64] = match
  const buffer = Buffer.from(base64, "base64")

  if (buffer.byteLength > MAX_FILE_SIZE_BYTES) {
    throw new Error("Reference image is too large. Maximum size is 10MB.")
  }

  return {
    buffer,
    mimeType,
  }
}

function dedupeReferences(references: ChatImageReference[]) {
  const seen = new Set<string>()

  return references.filter((reference) => {
    if (seen.has(reference.url)) {
      return false
    }

    seen.add(reference.url)
    return true
  })
}

async function uploadBufferToStorage({
  buffer,
  filenameHint,
  folder,
  mimeType,
  supabase,
  userId,
}: {
  buffer: Buffer
  filenameHint?: string
  folder: string
  mimeType: string
  supabase: SupabaseClient
  userId: string
}): Promise<StoredAsset> {
  const timestamp = Date.now()
  const randomStr = Math.random().toString(36).slice(2, 10)
  const extension = getFileExtension(mimeType)
  const safeStem = sanitizeFileStem(filenameHint, folder)
  const storagePath = `${userId}/${folder}/${timestamp}-${safeStem}-${randomStr}.${extension}`

  const { error: uploadError } = await supabase.storage
    .from("public-bucket")
    .upload(storagePath, buffer, {
      contentType: mimeType,
      upsert: false,
    })

  if (uploadError) {
    throw new Error(`Failed to upload ${folder} asset: ${uploadError.message}`)
  }

  const { data: urlData } = supabase.storage.from("public-bucket").getPublicUrl(storagePath)

  return {
    mimeType,
    storagePath,
    bucket: DEFAULT_UPLOAD_BUCKET,
    url: urlData.publicUrl,
  }
}

async function uploadReferenceImage(
  reference: ChatImageReference,
  index: number,
  supabase: SupabaseClient,
  userId: string,
) {
  if (!reference.url.startsWith("data:")) {
    const safeUrl = await validateExternalReferenceUrl({
      url: reference.url,
      expectedKind: "image",
      maxContentLengthBytes: MAX_FILE_SIZE_BYTES,
    })

    const ref = extractStorageObjectRef(safeUrl)
    return {
      mimeType: reference.mediaType ?? "image/png",
      storagePath: ref?.storagePath ?? inferStoragePathFromUrl(safeUrl),
      bucket: ref?.bucket ?? null,
      url: safeUrl,
    }
  }

  const { buffer, mimeType } = parseDataUrl(reference.url)

  if (!mimeType.startsWith("image/")) {
    throw new Error("Only image attachments can be used as image generation references.")
  }

  return uploadBufferToStorage({
    buffer,
    filenameHint: reference.filename ?? `reference-${index + 1}`,
    folder: "chat-reference-images",
    mimeType,
    supabase,
    userId,
  })
}

async function storedAssetToFile(
  reference: StoredAsset,
  index: number,
  supabase: SupabaseClient,
): Promise<File> {
  if (reference.storagePath) {
    const bucketsToTry: UploadBucket[] = reference.bucket
      ? [reference.bucket]
      : [DEFAULT_UPLOAD_BUCKET, "private-bucket"]

    let lastError: string | null = null
    for (const bucket of bucketsToTry) {
      const { data, error } = await supabase.storage.from(bucket).download(reference.storagePath)
      if (!error && data) {
        const mimeType = data.type || reference.mimeType || "image/png"
        return new File(
          [data],
          buildReferenceFilename({
            fallbackStem: `reference-${index + 1}`,
            mimeType,
            source: reference.storagePath,
          }),
          { type: mimeType },
        )
      }
      lastError = error?.message ?? "Unknown error"
    }

    throw new Error(`Failed to download reference image: ${lastError ?? "Unknown error"}`)
  }

  const safeUrl = await validateExternalReferenceUrl({
    url: reference.url,
    expectedKind: "image",
    maxContentLengthBytes: MAX_FILE_SIZE_BYTES,
  })

  const response = await fetch(safeUrl)
  if (!response.ok) {
    throw new Error(`Failed to fetch reference image: HTTP ${response.status}`)
  }

  const blob = await response.blob()
  const mimeType = blob.type || reference.mimeType || "image/png"
  return new File(
    [blob],
    buildReferenceFilename({
      fallbackStem: `reference-${index + 1}`,
      mimeType,
      source: reference.url,
    }),
    { type: mimeType },
  )
}

async function loadAssetReferences(
  assetIds: string[],
  supabase: SupabaseClient,
  userId: string,
): Promise<StoredAsset[]> {
  if (assetIds.length === 0) return []

  const { data, error } = await supabase
    .from("assets")
    .select("id, user_id, asset_type, asset_url, visibility, upload_id, supabase_storage_path, category")
    .in("id", assetIds)

  if (error) {
    throw new Error(`Failed to load saved assets: ${error.message}`)
  }

  const assets = (data ?? []).filter((asset) => {
    const isOwned = asset.user_id === userId
    const isPublic = asset.visibility === "public"
    return isOwned || isPublic
  })

  const invalidAsset = assets.find((asset) => asset.asset_type !== "image")
  if (invalidAsset) {
    throw new Error("Only saved image assets can be used as references for image generation.")
  }

  if (assets.length !== assetIds.length) {
    throw new Error("One or more saved assets could not be accessed.")
  }

  return Promise.all(
    assets.map(async (asset) => {
      const freshUrl = await resolveAssetAccessUrl(supabase, {
        asset_url: asset.asset_url,
        upload_id: asset.upload_id,
        supabase_storage_path: asset.supabase_storage_path,
        visibility: asset.visibility,
      })
      const absolute = absolutizeAssetUrl(freshUrl)
      const ref = extractStorageObjectRef(absolute)
      const storagePath =
        (typeof asset.supabase_storage_path === "string" && asset.supabase_storage_path.trim()) ||
        ref?.storagePath ||
        inferStoragePathFromUrl(absolute)

      return {
        id: asset.id as string,
        category: asset.category as string,
        mimeType: "image/png",
        storagePath,
        bucket: ref?.bucket ?? null,
        url: absolute,
      }
    }),
  )
}

async function maybeEnhancePrompt({
  modelIdentifier,
  prompt,
  referenceImageUrls,
  shouldEnhance,
}: {
  modelIdentifier: string
  prompt: string
  referenceImageUrls: string[]
  shouldEnhance: boolean
}) {
  if (!shouldEnhance) return prompt

  try {
    if (JSON_SUPPORTED_MODELS.has(modelIdentifier)) {
      return await enhancePromptForJSONModels(prompt, modelIdentifier, {
        imageUrls: referenceImageUrls,
      })
    }

    return await enhancePrompt(prompt, "generate")
  } catch (error) {
    console.error("[chat/generate-image] Prompt enhancement failed, using original prompt:", error)
    return prompt
  }
}

export function createGenerateImageTool({
  availableReferences,
  requireApproval = false,
  supabase,
  threadId,
  userId,
  studioBoardFields = null,
}: CreateGenerateImageToolOptions) {
  const availableReferenceMap = new Map(
    availableReferences.map((reference) => [reference.id, reference] as const),
  )

  return tool({
    description:
      "Generate or edit an image using any active UniCan image model. Use this when the user explicitly wants an image created now, especially if they name a model, ask for non-Nano output, or want you to use saved asset references. Pass reference images via **referenceIds** (`ref_1`…`ref_N` from the transcript manifest, `upl_<uuid>` / `gen_<uuid>`, raw UUID, or **mediaId** from listRecentGenerations). Deprecated alias: **mediaIds**. Attachments are not auto-included. If this returns **pending**, do not call awaitGeneration unless another tool in this same turn immediately needs the generated result.\n\n" +
      "Some models (including GPT Image 2) handle long, structured text well—including **stringified JSON** visual recipes. When the user supplies a full JSON recipe, blueprint, or asks for **full JSON** / **verbatim** / **no condensation**, pass that **entire** string as `prompt` and set **`rawPrompt: true`** so nothing rewrites or shortens it server-side. Do not summarize JSON into prose unless they asked for a shorter prompt.",
    inputSchema: z.object({
      prompt: z
        .string()
        .min(2)
        .describe(
          "Image brief for the model—plain prose or stringified JSON, depending on the model and user intent. If the user gave detailed or explicit wording, a full JSON recipe, or asked for exact/literal/full JSON use, paste it verbatim. Only rewrite or expand when the user message was vague and they did not forbid changes.",
        ),
      modelIdentifier: z
        .string()
        .min(1)
        .max(120)
        .optional()
        .describe("Image model identifier, preferably selected from listModels. Defaults to openai/gpt-image-2.6/flare."),
      aspectRatio: z
        .string()
        .min(1)
        .max(32)
        .optional()
        .describe("Preferred aspect ratio. It must match the selected model's supported aspect ratios from listModels. For GPT Image models, rely on the model's returned ratio list instead of guessing."),
      resolution: z
        .string()
        .min(1)
        .max(32)
        .optional()
        .describe("Optional output quality/resolution when the selected model exposes a resolution option in listModels. For Grok Image 2 this is Quality: `1k` or `2k`."),
      quality: z
        .enum(["low", "medium", "high"])
        .optional()
        .describe("Optional image quality. For Grok Image 2 this is Thinking: `low` is off (10 credits) and `medium` is on (20 credits); `high` is treated as `medium`. For GPT Image 2 use low, medium, or high."),
      variantCount: z
        .number()
        .int()
        .min(1)
        .max(4)
        .optional()
        .describe("How many image variations to generate. Keep this low unless the user explicitly asks for multiple options."),
      referenceIds: z
        .array(z.string().min(1))
        .max(MAX_REFERENCE_IMAGES)
        .optional()
        .describe(
          "Reference images: `ref_1`…`ref_N`, `upl_<uuid>` / `gen_<uuid>`, raw UUID, mediaId from listRecentGenerations, or a safe public https image URL.",
        ),
      mediaIds: z
        .array(mediaIdStringSchema)
        .max(MAX_REFERENCE_IMAGES)
        .optional()
        .describe("Deprecated alias for referenceIds."),
      assetIds: z
        .array(z.string().uuid())
        .max(MAX_REFERENCE_IMAGES)
        .optional()
        .describe("Saved image asset UUIDs returned by searchAssets. Do not pass URLs or storage paths here."),
      enhancePrompt: z
        .boolean()
        .optional()
        .describe(
          "Server-side prompt rewrite pass. Omit or false when the user supplied a finished prompt or asked for exact/verbatim/literal/no-rewrite. True only for brief underspecified asks where enhancement is appropriate. Ignored when rawPrompt is true.",
        ),
      rawPrompt: z
        .boolean()
        .optional()
        .describe(
          "Literal pass-through: the `prompt` string is sent to the image API with no server-side enhancement or rewriting. Use for stringified JSON visual recipes, copy-pasted prompt packs, or whenever the user asked for full JSON / verbatim / no condensation. When true, overrides enhancePrompt.",
        ),
    }),
    needsApproval: requireApproval,
    strict: true,
    execute: async ({
      aspectRatio,
      assetIds = [],
      enhancePrompt: shouldEnhance = false,
      modelIdentifier = DEFAULT_IMAGE_MODEL,
      prompt,
      quality,
      mediaIds = [],
      rawPrompt = false,
      referenceIds = [],
      resolution,
      variantCount = 1,
    }) => {
      const { references: resolvedFromIds, warnings: referenceWarnings } =
        referenceIds.length > 0 || mediaIds.length > 0
          ? await resolveToolImageReferences({
              supabase,
              userId,
              threadId,
              referenceIds,
              mediaIds,
              availableReferenceMap: availableReferenceMap,
              allowCrossThread: true,
            })
          : { references: [] as ChatImageReference[], warnings: [] as string[] }

      const referenceCandidates = dedupeReferences(resolvedFromIds).slice(0, MAX_REFERENCE_IMAGES)

      const [uploadedReferences, assetReferences, modelResponse] = await Promise.all([
        Promise.all(
          referenceCandidates.map((reference, index) =>
            uploadReferenceImage(reference, index, supabase, userId),
          ),
        ),
        loadAssetReferences(assetIds, supabase, userId),
        supabase
          .from("models")
          .select("*")
          .eq("identifier", modelIdentifier)
          .eq("type", "image")
          .eq("is_active", true)
          .single(),
      ])

      if (modelResponse.error || !modelResponse.data) {
        throw new Error(`Model "${modelIdentifier}" not found or is inactive`)
      }

      const modelData = modelResponse.data
      const maxImages = Math.max(1, Number(modelData.max_images ?? 1) || 1)
      const effectiveVariantCount = Math.min(variantCount, maxImages)
      const allReferences = [...uploadedReferences, ...assetReferences].slice(0, MAX_REFERENCE_IMAGES)
      const characterAssetId =
        (assetReferences.find((asset) => asset.category === "character")?.id as string | undefined) ?? null
      const referenceImageUrls = allReferences.map((reference) => reference.url)
      const referenceImageStoragePaths = allReferences
        .map((reference) => reference.storagePath)
        .filter((value): value is string => Boolean(value))
      if (isQwenImageEditPlusLoraModel(modelIdentifier) && referenceImageUrls.length === 0) {
        throw new Error(
          "Qwen Image Edit Plus requires at least one reference image. Attach a source image or pass referenceIds/mediaIds.",
        )
      }

      const replicateReferenceImageInput = buildReplicateReferenceImageInput(modelIdentifier, referenceImageUrls)
      const replicateReferenceImageStoragePaths =
        isQwenImageEditPlusLoraModel(modelIdentifier)
          ? referenceImageStoragePaths.slice(0, 1)
          : replicateReferenceImageInput.usedReferenceImageUrls.length === referenceImageUrls.length
            ? referenceImageStoragePaths
            : referenceImageStoragePaths.slice(0, replicateReferenceImageInput.usedReferenceImageUrls.length)
      const replicateInputDefaults = parseReplicateInputDefaults(modelData.parameters)
      const finalPrompt = rawPrompt
        ? prompt
        : await maybeEnhancePrompt({
            modelIdentifier,
            prompt,
            referenceImageUrls,
            shouldEnhance,
          })
      const provider = String(modelData.provider ?? "").toLowerCase()
      const pricingQuote = resolveGenerationPricingQuote({
        model: {
          identifier: modelIdentifier,
          type: "image",
          model_cost: modelData.model_cost,
          pricing_config: modelData.pricing_config,
        },
        parameters: buildImagePricingParameters({
          resolution:
            resolution ??
            (typeof replicateInputDefaults.resolution === "string"
              ? replicateInputDefaults.resolution
              : null),
          quality:
            quality ?? (typeof replicateInputDefaults.quality === "string"
              ? replicateInputDefaults.quality
              : null),
          size:
            typeof replicateInputDefaults.size === "string" ? replicateInputDefaults.size : null,
        }),
        outputCount: effectiveVariantCount,
      })
      const requiredCredits = pricingQuote.quotedCredits
      const pricingSnapshot = pricingQuote.pricingSnapshot

      if (provider === "gateway") {
        const hasCredits = await checkUserHasCredits(userId, requiredCredits, supabase)
        if (!hasCredits) {
          throw new Error(`Insufficient credits. This generation requires ${requiredCredits} credits.`)
        }

        const gatewayReferenceUrls = referenceImageUrls.slice(0, 3)
        const resolvedQuality = isGrokImage2Identifier(modelIdentifier)
          ? normalizeGrokImage2Quality(
              quality ??
                (typeof replicateInputDefaults.quality === "string"
                  ? replicateInputDefaults.quality
                  : null),
            )
          : quality ??
            (typeof replicateInputDefaults.quality === "string" &&
            ["low", "medium", "high"].includes(replicateInputDefaults.quality)
              ? (replicateInputDefaults.quality as "low" | "medium" | "high")
              : "low")
        const resolvedResolution = isGrokImage2Identifier(modelIdentifier)
          ? normalizeGrokImage2Resolution(
              resolution ??
                (typeof replicateInputDefaults.resolution === "string"
                  ? replicateInputDefaults.resolution
                  : null),
            )
          : resolution === "1k" || resolution === "2k"
            ? resolution
            : replicateInputDefaults.resolution === "2k"
              ? "2k"
              : "1k"

        let base64Images: string[]
        if (shouldUseDirectXaiImageEdits(provider, modelIdentifier, gatewayReferenceUrls.length)) {
          base64Images = await callXaiImageEdits({
            modelIdentifier,
            prompt: finalPrompt,
            referenceImageUrls: gatewayReferenceUrls,
            n: effectiveVariantCount,
            aspectRatio,
            quality: resolvedQuality,
            resolution: resolvedResolution,
          })
        } else {
          const resolvedXaiAspectRatio = resolveXaiAspectRatio(aspectRatio)
          const result = await generateImage({
            model: modelIdentifier,
            prompt: finalPrompt,
            ...(resolvedXaiAspectRatio && resolvedXaiAspectRatio !== "auto"
              ? { aspectRatio: resolvedXaiAspectRatio as `${number}:${number}` }
              : {}),
            ...(effectiveVariantCount > 1 ? { n: effectiveVariantCount } : {}),
            providerOptions: {
              xai: {
                quality: resolvedQuality,
                resolution: resolvedResolution,
              },
            },
          })

          base64Images = result.images?.length
            ? result.images.map((image) => image.base64)
            : result.image?.base64
              ? [result.image.base64]
              : []
        }

        if (base64Images.length === 0) {
          throw new Error("AI Gateway returned no images.")
        }

        const persisted = await persistGeneratedBase64Images({
          aspectRatio: aspectRatio ?? null,
          base64Images,
          modelIdentifier,
          prompt: finalPrompt,
          referenceImageStoragePaths: referenceImageStoragePaths.slice(0, 3),
          requiredCredits,
          studioBoardFields,
          supabase,
          tool: "chat-generate-image",
          userId,
        })

        return {
          aspectRatio: aspectRatio ?? null,
          creditsUsed: persisted.creditsUsed,
          images: persisted.images.map((image) => ({
            mimeType: image.mimeType,
            storagePath: image.storagePath,
            url: image.url,
          })),
          message:
            persisted.images.length === 1
              ? `Generated 1 image with ${modelIdentifier}.`
              : `Generated ${persisted.images.length} images with ${modelIdentifier}.`,
          model: modelIdentifier,
          status: "completed" as const,
          usedReferenceCount: gatewayReferenceUrls.length,
          referenceImageUrls: gatewayReferenceUrls,
          variantCount: persisted.images.length,
          ...(referenceWarnings.length > 0 ? { warnings: referenceWarnings } : {}),
        }
      }

      if (provider === "xai") {
        const hasCredits = await checkUserHasCredits(userId, requiredCredits, supabase)
        if (!hasCredits) {
          throw new Error(`Insufficient credits. This generation requires ${requiredCredits} credits.`)
        }

        if (!process.env.XAI_API_KEY) {
          throw new Error("XAI_API_KEY environment variable is not set.")
        }

        const xaiModelIdentifier = modelIdentifier.replace(/^xai\//, "")
        let base64Images: string[]

        if (referenceImageUrls.length > 0) {
          base64Images = await callXaiImageEdits({
            modelIdentifier,
            prompt: finalPrompt,
            referenceImageUrls,
            n: effectiveVariantCount,
            aspectRatio,
          })
        } else {
          const resolvedXaiAspectRatio = resolveXaiAspectRatio(aspectRatio)
          const result = await generateImage({
            model: xai.image(xaiModelIdentifier),
            prompt: finalPrompt,
            ...(resolvedXaiAspectRatio && resolvedXaiAspectRatio !== "auto"
              ? { aspectRatio: resolvedXaiAspectRatio as `${number}:${number}` }
              : {}),
            ...(effectiveVariantCount > 1 ? { n: effectiveVariantCount } : {}),
          })

          base64Images = result.images?.length
            ? result.images.map((image) => image.base64)
            : result.image?.base64
              ? [result.image.base64]
              : []
        }

        if (base64Images.length === 0) {
          throw new Error("xAI returned no images.")
        }

        const persisted = await persistGeneratedBase64Images({
          aspectRatio: aspectRatio ?? null,
          base64Images,
          modelIdentifier,
          prompt: finalPrompt,
          referenceImageStoragePaths,
          requiredCredits,
          studioBoardFields,
          supabase,
          tool: "chat-generate-image",
          userId,
        })

        return {
          aspectRatio: aspectRatio ?? null,
          creditsUsed: persisted.creditsUsed,
          images: persisted.images.map((image) => ({
            mimeType: image.mimeType,
            storagePath: image.storagePath,
            url: image.url,
          })),
          message:
            persisted.images.length === 1
              ? `Generated 1 image with ${modelIdentifier}.`
              : `Generated ${persisted.images.length} images with ${modelIdentifier}.`,
          model: modelIdentifier,
          status: "completed" as const,
          usedReferenceCount: referenceImageUrls.length,
          referenceImageUrls,
          variantCount: persisted.images.length,
          ...(referenceWarnings.length > 0 ? { warnings: referenceWarnings } : {}),
        }
      }

      if (provider === "wavespeed" && modelIdentifier === "wavespeed-ai/qwen-image-2.1") {
        const hasCredits = await checkUserHasCredits(userId, requiredCredits, supabase)
        if (!hasCredits) {
          throw new Error(`Insufficient credits. This generation requires ${requiredCredits} credits.`)
        }
        if (!process.env.WAVESPEED_API_KEY) {
          throw new Error("WAVESPEED_API_KEY environment variable is not set.")
        }
        const waveSpeedRequest = buildQwenImage21WaveSpeedRequest({
          prompt: finalPrompt,
          referenceImageUrls,
          aspectRatio: aspectRatio ?? null,
          resolution: resolution ?? null,
          outputFormat: "png",
          seed: null,
          loras: null,
        })
        const requestId = await submitWaveSpeedPrediction(waveSpeedRequest.endpoint, waveSpeedRequest.input)
        const { data: pendingGeneration, error: saveError } = await supabase
          .from("generations")
          .insert({
            user_id: userId,
            prompt: finalPrompt,
            supabase_storage_path: null,
            reference_images_supabase_storage_path:
              referenceImageStoragePaths.length > 0 ? referenceImageStoragePaths : null,
            aspect_ratio: waveSpeedRequest.resolvedAspectRatio,
            model: modelIdentifier,
            type: "image",
            is_public: true,
            tool: "chat-generate-image",
            status: "pending",
            replicate_prediction_id: requestId,
            fal_request_id: requestId,
            fal_endpoint_id: wavespeedStoredEndpoint(waveSpeedRequest.endpoint),
            quoted_credits: requiredCredits,
            pricing_snapshot: pricingSnapshot,
            character_asset_id: characterAssetId,
            ...(threadId ? { chat_thread_id: threadId } : {}),
            ...studioBoardFieldsForIndex(studioBoardFields, 0),
          })
          .select("id")
          .single()

        if (saveError || !pendingGeneration) {
          console.error("[chat/generate-image] Failed to save WaveSpeed pending generation:", saveError)
          throw new Error("Failed to create pending image generation.")
        }

        return {
          aspectRatio: waveSpeedRequest.resolvedAspectRatio,
          generationId: pendingGeneration.id,
          model: modelIdentifier,
          nextStepHint:
            "Only call awaitGeneration when a later tool in this same turn needs the finished image (for example image -> video or image -> draft). Otherwise reply to the user and stop.",
          predictionId: requestId,
          status: "pending" as const,
          usedReferenceCount: referenceImageUrls.length,
          referenceImageUrls,
          variantCount: effectiveVariantCount,
          ...(referenceWarnings.length > 0 ? { warnings: referenceWarnings } : {}),
        }
      }

      if (provider === "wavespeed") {
        throw new Error(`Unsupported WaveSpeed image model: ${modelIdentifier}`)
      }

      if (provider === "fal" && isSupportedFalImageModel(modelIdentifier)) {
        const hasCredits = await checkUserHasCredits(userId, requiredCredits, supabase)
        if (!hasCredits) {
          throw new Error(`Insufficient credits. This generation requires ${requiredCredits} credits.`)
        }

        if (!process.env.FAL_KEY) {
          throw new Error("FAL_KEY environment variable is not set.")
        }

        const falRequest = buildFalImageRequest({
          aspectRatio,
          enablePromptExpansion: true,
          enableSafetyChecker: false,
          modelIdentifier,
          numImages: effectiveVariantCount,
          outputFormat: "png",
          prompt: finalPrompt,
          referenceImageUrls,
        })
        const { requestId, endpointId: falEndpoint } = await submitFalImageQueue(
          falRequest.endpointId,
          falRequest.input,
        )

        const { data: pendingGeneration, error: saveError } = await supabase
          .from("generations")
          .insert({
            user_id: userId,
            prompt: finalPrompt,
            supabase_storage_path: null,
            reference_images_supabase_storage_path:
              referenceImageStoragePaths.length > 0 ? referenceImageStoragePaths : null,
            aspect_ratio: falRequest.resolvedAspectRatio,
            model: modelIdentifier,
            type: "image",
            is_public: true,
            tool: "chat-generate-image",
            status: "pending",
            replicate_prediction_id: requestId,
            fal_request_id: requestId,
            fal_endpoint_id: falEndpoint,
            quoted_credits: requiredCredits,
            pricing_snapshot: pricingSnapshot,
            character_asset_id: characterAssetId,
            ...(threadId ? { chat_thread_id: threadId } : {}),
            ...studioBoardFieldsForIndex(studioBoardFields, 0),
          })
          .select("id")
          .single()

        if (saveError || !pendingGeneration) {
          console.error("[chat/generate-image] Failed to save Fal pending generation:", saveError)
          throw new Error("Failed to create pending image generation.")
        }

        return {
          aspectRatio: falRequest.resolvedAspectRatio,
          generationId: pendingGeneration.id,
          model: modelIdentifier,
          nextStepHint:
            "Only call awaitGeneration when a later tool in this same turn needs the finished image (for example image -> video or image -> draft). Otherwise reply to the user and stop.",
          predictionId: requestId,
          status: "pending" as const,
          usedReferenceCount: referenceImageUrls.length,
          referenceImageUrls,
          variantCount: effectiveVariantCount,
          ...(referenceWarnings.length > 0 ? { warnings: referenceWarnings } : {}),
        }
      }

      if (provider === "fal") {
        throw new Error(`Unsupported Fal image model: ${modelIdentifier}`)
      }

      let resolvedAspectRatio =
        aspectRatio ??
        (referenceImageUrls.length > 0 && modelIdentifier === "xai/grok-imagine-image-quality"
          ? null
          : referenceImageUrls.length > 0
            ? "match_input_image"
            : "1:1")
      let replicateInput: Record<string, unknown>

      if (isQwenImageEditPlusLoraModel(modelIdentifier)) {
        const qwenEditRequest = buildReplicateQwenImageEditPlusInput({
          aspectRatio: resolvedAspectRatio,
          defaults: replicateInputDefaults,
          prompt: finalPrompt,
          referenceImageUrls,
        })
        resolvedAspectRatio = qwenEditRequest.resolvedAspectRatio
        replicateInput = qwenEditRequest.input
      } else if (isReplicateGptImage2Model(modelIdentifier)) {
        const replicateGptImage2ReferenceImages = await Promise.all(
          allReferences.map((reference, index) => storedAssetToFile(reference, index, supabase)),
        )
        const gptImage2Request = buildReplicateGptImage2Input({
          aspectRatio,
          numberOfImages: effectiveVariantCount,
          prompt: finalPrompt,
          referenceImages: replicateGptImage2ReferenceImages,
        })
        resolvedAspectRatio = gptImage2Request.resolvedAspectRatio
        replicateInput = gptImage2Request.input
      } else {
        const usesDimensions = modelUsesDimensions(modelData.parameters)
        replicateInput = {
          prompt: finalPrompt,
          ...(effectiveVariantCount > 1 ? { num_outputs: effectiveVariantCount } : {}),
        }

        if (usesDimensions) {
          const dims = aspectRatioToDimensions(resolvedAspectRatio ?? "1:1")
          replicateInput.width = dims.width
          replicateInput.height = dims.height
        } else if (resolvedAspectRatio) {
          replicateInput.aspect_ratio = resolvedAspectRatio
        }

        Object.assign(replicateInput, replicateReferenceImageInput.input)

        if (resolution) {
          replicateInput.resolution = resolution
        }

        if (modelIdentifier === "google/nano-banana-2") {
          replicateInput.google_search = true
          replicateInput.image_search = true
        }

        if (Object.keys(replicateInputDefaults).length > 0) {
          Object.assign(replicateInput, replicateInputDefaults)
        }
      }
      applyMinimalReplicateImageModeration(modelIdentifier, replicateInput)

      const webhookBase = process.env.REPLICATE_WEBHOOK_BASE_URL?.replace(/\/$/, "")
      if (webhookBase) {
        const hasCredits = await checkUserHasCredits(userId, requiredCredits, supabase)
        if (!hasCredits) {
          throw new Error(`Insufficient credits. This generation requires ${requiredCredits} credits.`)
        }

        const replicate = new Replicate({
          auth: process.env.REPLICATE_API_TOKEN,
        })
        const webhookUrl = `${webhookBase}/api/webhooks/replicate`
        const replicateModelMatch = modelIdentifier.match(/^([^/]+\/[^:]+):(.+)$/)
        const prediction = await replicate.predictions.create(
          replicateModelMatch
            ? {
                version: replicateModelMatch[2],
                input: replicateInput,
                webhook: webhookUrl,
                webhook_events_filter: ["completed"],
              }
            : {
                model: modelIdentifier as `${string}/${string}`,
                input: replicateInput,
                webhook: webhookUrl,
                webhook_events_filter: ["completed"],
              },
        )

        const { data: pendingGeneration, error: saveError } = await supabase
          .from("generations")
          .insert({
            user_id: userId,
            prompt: finalPrompt,
            supabase_storage_path: null,
            reference_images_supabase_storage_path:
              replicateReferenceImageStoragePaths.length > 0 ? replicateReferenceImageStoragePaths : null,
            aspect_ratio: resolvedAspectRatio,
            model: modelIdentifier,
            type: "image",
            is_public: true,
            tool: "chat-generate-image",
            status: "pending",
            replicate_prediction_id: prediction.id,
            quoted_credits: requiredCredits,
            pricing_snapshot: pricingSnapshot,
            ...(threadId ? { chat_thread_id: threadId } : {}),
            ...studioBoardFieldsForIndex(studioBoardFields, 0),
          })
          .select("id")
          .single()

        if (saveError || !pendingGeneration) {
          console.error("[chat/generate-image] Failed to save generation row:", saveError)
          throw new Error("Failed to create pending image generation.")
        }

        return {
          aspectRatio: resolvedAspectRatio,
          generationId: pendingGeneration.id,
          model: modelIdentifier,
          nextStepHint:
            "Only call awaitGeneration when a later tool in this same turn needs the finished image (for example image -> video or image -> draft). Otherwise reply to the user and stop.",
          predictionId: prediction.id,
          status: "pending" as const,
          usedReferenceCount: replicateReferenceImageInput.usedReferenceImageUrls.length,
          referenceImageUrls: replicateReferenceImageInput.usedReferenceImageUrls,
          variantCount: effectiveVariantCount,
          ...(referenceWarnings.length > 0 ? { warnings: referenceWarnings } : {}),
        }
      }

      const persisted = await runReplicatePollingImageGeneration({
        aspectRatio: resolvedAspectRatio,
        modelIdentifier,
        prompt: finalPrompt,
        referenceImageStoragePaths: replicateReferenceImageStoragePaths,
        replicateInput,
        requiredCredits,
        studioBoardFields,
        supabase,
        tool: "chat-generate-image",
        userId,
      })

      return {
        aspectRatio: resolvedAspectRatio,
        creditsUsed: persisted.creditsUsed,
        images: persisted.images.map((image) => ({
          mimeType: image.mimeType,
          storagePath: image.storagePath,
          url: image.url,
        })),
        message:
          persisted.images.length === 1
              ? `Generated 1 image with ${modelIdentifier}.`
              : `Generated ${persisted.images.length} images with ${modelIdentifier}.`,
        model: modelIdentifier,
        status: "completed" as const,
        usedReferenceCount: replicateReferenceImageInput.usedReferenceImageUrls.length,
        referenceImageUrls: replicateReferenceImageInput.usedReferenceImageUrls,
        variantCount: persisted.images.length,
        ...(referenceWarnings.length > 0 ? { warnings: referenceWarnings } : {}),
      }
    },
  })
}
