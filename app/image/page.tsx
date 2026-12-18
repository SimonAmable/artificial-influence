"use client"
import { useStudioMode } from "@/components/media-modes"
import { withStudioModels } from "@/lib/studio-modes"

import * as React from "react"
import { flushSync } from "react-dom"
import { GeneratorLayout } from "@/components/shared/layout/generator-layout"
import {
  InfluencerInputBox,
  InfluencerShowcaseCard,
  type InfluencerInputSnapshot,
} from "@/components/tools/influencer"
import { ImageStudioToolInput } from "@/components/tools/image-studio"
import { resolveStudioToolAspectRatio } from "@/lib/image/studio-tools/resolve-auto-aspect"
import {
  DEFAULT_STUDIO_TOOL_OUTPUT_TIER,
  type StudioToolOutputTier,
} from "@/lib/image/studio-tools/pricing"
import {
  appendCharacterSwapVisionHints,
  buildStudioToolGenerationRequest,
  fetchCharacterSwapVisionHints,
  getStudioToolByUiModel,
  useEffectiveImageModels,
  validateDualReferenceSwapState,
} from "@/lib/image/studio-tools"
import { ImageGrid, type GridItem } from "@/components/shared/display/image-grid"
import { useGenerationTasks } from "@/components/generation-companion/generation-tasks-provider"
// import { GenerationHistoryColumn } from "@/components/shared/display/generation-history-column" // Temporarily disabled
import { useLayoutMode } from "@/components/shared/layout/layout-mode-context"
import { ImageUpload } from "@/components/shared/upload/photo-upload"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { useDefaultEnhancePrompt } from "@/hooks/use-default-enhance-prompt"
import { DEFAULT_IMAGE_MODEL_IDENTIFIER, MODEL_IDENTIFIERS } from "@/lib/constants/models"
import { QwenLoraControl } from "@/components/tools/influencer/qwen-lora-control"
import { ViralClonerHandoffButton } from "@/components/tools/viral-cloner/viral-cloner-handoff-button"
import { useQwenImageLoras } from "@/hooks/use-qwen-image-loras"
import { waveSpeedLoraSlotsToPayload } from "@/lib/image/wavespeed-loras"
import { useRouter, useSearchParams } from "next/navigation"
import { consumeImageGenerationIntent } from "@/lib/image/image-generation-intent"
import { appendImageReferencesToFormData } from "@/lib/image/append-references-to-form-data"
import { resolveAndStoreReferenceImage } from "@/lib/image/ensure-stored-reference-image"
import { resolveReferenceImageForGeneration } from "@/lib/image/resolve-reference-for-generation"
import { CreateAssetDialog } from "@/components/canvas/create-asset-dialog"
import { SaveExampleDialog, type SaveExampleSnapshot } from "@/components/image/save-example-dialog"
import { ImageEditorDialog } from "@/components/image-editor"
import {
  type GenerateImageAcceptedPayload,
  isInsufficientCreditsError,
  isInsufficientCreditsMessage,
} from "@/lib/generate-image-client"
import {
  toUserFacingGenerationError,
  tryShowContentModerationToast,
} from "@/lib/content-moderation-toast"
import { toast } from "sonner"
import {
  getDefaultAspectRatioForModel,
  getSupportedAspectRatios,
  pickRetainedAspectRatio,
  resolveAspectRatioForRequest,
} from "@/lib/utils/aspect-ratios"
import type { AttachedRef } from "@/lib/commands/types"
import { CharacterChip } from "@/components/shared/selectors/character-chip"
import { influencerControlPillClassName } from "@/components/tools/influencer/animated-control-item"
import { useActiveCharacter } from "@/hooks/use-active-character"
import { withCharacterRef } from "@/lib/characters/active-character"
import { buildPromptWithRefs } from "@/lib/commands/build-prompt"
import {
  brandRefsOnly,
  getImageAssetUrlsFromRefChips,
  hasVideoOrAudioAssetRefs,
} from "@/lib/commands/ref-image-pipeline"
import { stripImageMetadataAndDownload } from "@/lib/images/strip-metadata"
import { showCreditsUpsellToast } from "@/lib/pricing-upsell"
import { useAIChatDockInsetRight } from "@/components/ai-chat"
import { SavedExamplesGallery } from "@/components/image/saved-examples-gallery"
import type { SavedExample } from "@/lib/examples/types"
import {
  FanvueImageActionDialog,
  type FanvueImageActionMode,
} from "@/components/content/fanvue-image-action-dialog"
import { currentProduct } from "@/lib/product/current"
import {
  type Model,
  type ModelInputValues,
} from "@/lib/types/models"
import { getDefaultImageModelParameters } from "@/lib/pricing-parameter-ui"

interface ImageHistoryItem {
  id?: string
  url: string
  model: string | null
  prompt: string | null
  tool?: string | null
  aspectRatio?: string | null
  type?: string | null
  createdAt?: string | null
  reference_image_urls?: string[]
}

interface PendingImageRequest {
  clientRequestId: string
  startedAt: string
  phase: "pending" | "generating"
  prompt: string | null
  model: string
  tool: string
  aspectRatio: string | null
  referenceImageUrls: string[]
  /** Batch size for this request (`n` / selectedNumImages); one grid placeholder per image. */
  numImages: number
  generationId?: string | null
  predictionId?: string | null
}


function getQualityModelParameters(model: Model | null): ModelInputValues {
  return getDefaultImageModelParameters(model)
}

function createClientRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }

  return `pending-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function removeSlotByClientId(requests: PendingImageRequest[], clientRequestId: string) {
  return requests.filter((request) => request.clientRequestId !== clientRequestId)
}

function prependUniqueHistoryItems(
  currentItems: ImageHistoryItem[],
  newItems: ImageHistoryItem[]
) {
  const seenUrls = new Set<string>()

  return [...newItems, ...currentItems].filter((item) => {
    if (seenUrls.has(item.url)) {
      return false
    }

    seenUrls.add(item.url)
    return true
  })
}

/** Avoid wiping client-prepended rows when a refetch returns before the DB lists the new URL (queued generations). */
function mergeRemoteHistoryWithLocal(
  previous: ImageHistoryItem[],
  serverRows: ImageHistoryItem[]
): ImageHistoryItem[] {
  const serverByUrl = new Map(serverRows.map((row) => [row.url, row]))
  const seen = new Set<string>()
  const out: ImageHistoryItem[] = []

  // Preserve current UI order so just-completed images stay pinned at the front.
  for (const localRow of previous) {
    if (seen.has(localRow.url)) continue
    seen.add(localRow.url)
    out.push(serverByUrl.get(localRow.url) ?? localRow)
  }

  // Append any server rows that are new to the client.
  for (const serverRow of serverRows) {
    if (seen.has(serverRow.url)) continue
    seen.add(serverRow.url)
    out.push(serverRow)
  }

  return out
}

function showImageGenerationErrorToast(message: string, err: unknown) {
  if (tryShowContentModerationToast(message, err, { toastId: "image-moderation-error" })) {
    return
  }

  toast.error("Image generation failed", {
    id: "image-generation-error",
    description: toUserFacingGenerationError(message, "Please try again."),
  })
}

const IMAGE_MODEL_QUERY_ALIASES: Record<string, string> = {
  "nano-banana-lite": "google/nano-banana-2-lite",
  "nano-banana": "google/nano-banana-2",
  flux2: "prunaai/flux-kontext-fast",
  "gpt-image": "openai/gpt-image-2.6/flare",
  "gpt-image-2": "openai/gpt-image-2",
  "gpt-image-2.5": "openai/gpt-image-2.5/flare",
  "gpt-image-2.6": "openai/gpt-image-2.6/flare",
  "gpt-image-flare": "openai/gpt-image-2.6/flare",
  "gpt-image-sunburst": "openai/gpt-image-2.6/sunburst",
  "grok-image-2": "xai/grok-imagine-image-2.0",
  "grok-imagine-2": "xai/grok-imagine-image-2.0",
  "xai/grok-imagine-image-2.0-preview": "xai/grok-imagine-image-2.0",
  "grok-imagine": "xai/grok-imagine-image",
  wan: "fal-ai/wan/v2.7",
  "wan-2.7": "fal-ai/wan/v2.7",
  "wan-pro": "fal-ai/wan/v2.7/pro",
  "wan-2.7-pro": "fal-ai/wan/v2.7/pro",
  "wan-2.7-pro-image": "fal-ai/wan/v2.7/pro",
  "qwen-image-2.1": "wavespeed-ai/qwen-image-2.1",
  "qwen-image-2-1": "wavespeed-ai/qwen-image-2.1",
  "qwen-image-3": "alibaba/qwen-image-3",
  "qwen-edit": "qwen/qwen-image-edit-plus-lora",
  "qwen-image-edit-plus": "qwen/qwen-image-edit-plus-lora",
}
const FAL_IMAGE_MODELS_WITH_SAFETY_CHECKER_FORCED_OFF = new Set([
  "fal-ai/qwen-image-2",
  "alibaba/qwen-image-3",
  "fal-ai/wan/v2.7",
  "fal-ai/wan/v2.7/pro",
  "openai/gpt-image-2",
  "openai/gpt-image-2.5/flare",
  "openai/gpt-image-2.5/sunburst",
  "openai/gpt-image-2.6/flare",
  "openai/gpt-image-2.6/sunburst",
  "google/nano-banana-2.1",
  "blackforestlabs/flux-3",
  "blackforestlabs/flux-3/klein",
  "bytedance/seedream-5-flash",
  "bytedance/seedream-4.5",
  "bytedance/seedream-5-lite",
  "bytedance/seedream-5-pro",
])
function ImagePageContent() {
  const layoutModeContext = useLayoutMode()
  const searchParams = useSearchParams()
  const router = useRouter()
  const activeCharacter = useActiveCharacter()
  
  if (!layoutModeContext) {
    throw new Error("ImagePage must be used within LayoutModeProvider")
  }
  
  const { layoutMode } = layoutModeContext
  const chatDockInsetRight = useAIChatDockInsetRight()
  const { tasks: persistedTasks, refresh: refreshGenerationTasks, markCompleted, removeTasks } = useGenerationTasks()
  const fixedPromptPanelStyle = React.useMemo(
    () => ({ right: chatDockInsetRight }),
    [chatDockInsetRight],
  )

  // State management
  const [prompt, setPrompt] = React.useState("")
  const [attachedCommandRefs, setAttachedCommandRefs] = React.useState<AttachedRef[]>([])
  const [referenceImage, setReferenceImage] = React.useState<ImageUpload | null>(null)
  const [referenceImages, setReferenceImages] = React.useState<ImageUpload[]>([])
  const [studioToolSourceImage, setStudioToolSourceImage] = React.useState<ImageUpload | null>(null)
  const [studioToolSceneImage, setStudioToolSceneImage] = React.useState<ImageUpload | null>(null)
  const [studioToolAdditionalInstructions, setStudioToolAdditionalInstructions] = React.useState("")
  const [studioToolAspectRatio, setStudioToolAspectRatio] = React.useState("match_input_image")
  const [studioToolOutputTier, setStudioToolOutputTier] = React.useState<StudioToolOutputTier>(DEFAULT_STUDIO_TOOL_OUTPUT_TIER)
  const [historyImages, setHistoryImages] = React.useState<ImageHistoryItem[]>([])
  const [savedExamples, setSavedExamples] = React.useState<SavedExample[]>([])
  const [examplesViewerId, setExamplesViewerId] = React.useState<string | null>(null)
  const [pendingRequests, setPendingRequests] = React.useState<PendingImageRequest[]>([])
  const [isHistoryLoading, setIsHistoryLoading] = React.useState(false)
  const [isExamplesLoading, setIsExamplesLoading] = React.useState(false)
  const [libraryTab, setLibraryTab] = React.useState<"history" | "examples">("examples")
  const [libraryColumnCount, setLibraryColumnCount] = React.useState(2)
  const [error, setError] = React.useState<string | null>(null)
  const reportImageInputError = React.useCallback((message: string) => {
    setError(message)
    toast.error(message, { id: "image-input-error" })
  }, [])
  const [historyError, setHistoryError] = React.useState<string | null>(null)
  const [examplesError, setExamplesError] = React.useState<string | null>(null)
  const [enhancePrompt, setEnhancePrompt] = React.useState(false)
  const { defaultEnhancePrompt, isReady: defaultEnhancePromptReady } =
    useDefaultEnhancePrompt()
  const enhancePromptSeededRef = React.useRef(false)
  const historyAbortRef = React.useRef<AbortController | null>(null)
  const historyRequestIdRef = React.useRef(0)
  const isGenerating = pendingRequests.length > 0
  const hasInitializedTabRef = React.useRef(false)

  const { models: imageCatalog, isLoading: modelsLoading } = useEffectiveImageModels()
  const effectiveImageModels = React.useMemo(() => withStudioModels(imageCatalog,"image"),[imageCatalog])
  
  const [selectedModel, setSelectedModel] = React.useState<string>("")
  const studio = useStudioMode(selectedModel, prompt, {
    images: [...(referenceImages.length ? referenceImages : referenceImage ? [referenceImage] : []),
      ...getImageAssetUrlsFromRefChips(attachedCommandRefs).map(url=>({url}))]
  })
  const [selectedAspectRatio, setSelectedAspectRatio] = React.useState<string>("match_input_image")
  const [selectedNumImages, setSelectedNumImages] = React.useState<number>(1)
  const [selectedModelParameters, setSelectedModelParameters] = React.useState<ModelInputValues>({})
  const { loras: qwenLoras, setLoras: setQwenLoras } = useQwenImageLoras()
  const showQwenLoraControl = selectedModel === MODEL_IDENTIFIERS.QWEN_IMAGE_21
  const prevModelForAspectRef = React.useRef<string | null>(null)
  const selectedStudioTool = React.useMemo(
    () => getStudioToolByUiModel(selectedModel),
    [selectedModel],
  )
  const previousStudioModeRef = React.useRef(false)
  const selectedModelObject = React.useMemo(
    () => effectiveImageModels.find((model) => model.identifier === selectedModel) ?? null,
    [effectiveImageModels, selectedModel]
  )

  // Move references between the regular composer and the two-slot custom-tool
  // composer. This keeps one authoritative copy of each image, so removing an
  // asset cannot leave a hidden URL behind.
  React.useEffect(() => {
    const isStudioMode = Boolean(selectedStudioTool)
    const wasStudioMode = previousStudioModeRef.current

    if (isStudioMode && !wasStudioMode) {
      const incoming = [
        ...referenceImages,
        ...(referenceImage ? [referenceImage] : []),
      ]
      if (incoming.length > 0) {
        setStudioToolSourceImage(incoming[0] ?? null)
        setStudioToolSceneImage(incoming[1] ?? null)
        setReferenceImages(incoming.slice(2))
        setReferenceImage(null)
      }
    } else if (!isStudioMode && wasStudioMode) {
      const outgoing = [studioToolSourceImage, studioToolSceneImage].filter(
        (image): image is ImageUpload => Boolean(image),
      )
      if (outgoing.length > 0) {
        setReferenceImages((current) => [...outgoing, ...current])
      }
      setStudioToolSourceImage(null)
      setStudioToolSceneImage(null)
      setStudioToolAdditionalInstructions("")
    }

    previousStudioModeRef.current = isStudioMode
  }, [
    referenceImage,
    referenceImages,
    selectedStudioTool,
    studioToolSceneImage,
    studioToolSourceImage,
  ])
  
  // Create asset dialog state
  const [createAssetDialogOpen, setCreateAssetDialogOpen] = React.useState(false)
  const [selectedImageForAsset, setSelectedImageForAsset] = React.useState<{ url: string; index: number } | null>(null)
  const [saveExampleDialogOpen, setSaveExampleDialogOpen] = React.useState(false)
  const [saveExampleSnapshot, setSaveExampleSnapshot] = React.useState<SaveExampleSnapshot | null>(null)
  const [editingExample, setEditingExample] = React.useState<SavedExample | null>(null)
  const [imageEditorOpen, setImageEditorOpen] = React.useState(false)
  const [fanvueActionOpen, setFanvueActionOpen] = React.useState(false)
  const [fanvueActionMode, setFanvueActionMode] = React.useState<FanvueImageActionMode>("vault")
  const [fanvueActionImageUrl, setFanvueActionImageUrl] = React.useState<string | null>(null)
  const showFanvueContentActions = currentProduct.id === "presence-studio"
  const [imageEditorUrl, setImageEditorUrl] = React.useState<string | null>(null)

  // Upscale: which image is currently upscaling (by URL)
  const [upscalingImageUrl, setUpscalingImageUrl] = React.useState<string | null>(null)
  const [removingBackgroundImageUrl, setRemovingBackgroundImageUrl] = React.useState<string | null>(null)
  const [removingMetadataImageUrl, setRemovingMetadataImageUrl] = React.useState<string | null>(null)
  const [shouldAutoGenerate, setShouldAutoGenerate] = React.useState(false)
  const autoGenerateHandoffConsumedRef = React.useRef(false)
  const pendingAutoGenerateModelRef = React.useRef<string | null>(null)
  const lastLoadedReferenceImageUrlRef = React.useRef<string | null>(null)
  const lastLoadedSourceImageUrlRef = React.useRef<string | null>(null)
  const lastLoadedSceneImageUrlRef = React.useRef<string | null>(null)
  const lastLoadedCharacterAssetIdRef = React.useRef<string | null>(null)

  // Set default model when models load.
  React.useEffect(() => {
    if (effectiveImageModels.length > 0 && !selectedModel) {
      const defaultModel =
        effectiveImageModels.find((m) => m.identifier === DEFAULT_IMAGE_MODEL_IDENTIFIER) ??
        effectiveImageModels.find((m) => m.identifier === "openai/gpt-image-2.5/flare") ??
        effectiveImageModels[0]
      setSelectedModel(defaultModel.identifier)
      setSelectedAspectRatio(getDefaultAspectRatioForModel(defaultModel))
    }
  }, [effectiveImageModels, selectedModel])

  const lastLoadedModelParam = React.useRef<string | null>(null)

  // Apply `?model=` from the URL when the param or catalog changes, not when the user
  // changes the selector (including `selectedModel` here re-ran the effect and reset
  // the choice back to the URL on every pick).
  React.useEffect(() => {
    if (effectiveImageModels.length === 0) return

    const rawModelParam = searchParams.get("model")
    if (!rawModelParam) return
    
    if (rawModelParam === lastLoadedModelParam.current) return

    const normalized = rawModelParam.trim().toLowerCase()
    const targetIdentifier = IMAGE_MODEL_QUERY_ALIASES[normalized] ?? rawModelParam.trim()
    const resolvedModel = effectiveImageModels.find(
      (model) => model.identifier.toLowerCase() === targetIdentifier.toLowerCase()
    )

    if (!resolvedModel) return

    setSelectedModel((prev) =>
      prev === resolvedModel.identifier ? prev : resolvedModel.identifier
    )
    
    lastLoadedModelParam.current = rawModelParam
  }, [searchParams, effectiveImageModels])

  // Dashboard hero (or other routes) can hand off intent via sessionStorage + ?generate=1.
  React.useEffect(() => {
    if (autoGenerateHandoffConsumedRef.current) return
    if (searchParams.get("generate") !== "1") return
    if (effectiveImageModels.length === 0) return

    autoGenerateHandoffConsumedRef.current = true

    const intent = consumeImageGenerationIntent()
    const nextParams = new URLSearchParams(searchParams.toString())
    nextParams.delete("generate")
    const nextQuery = nextParams.toString()
    router.replace(nextQuery ? `/image?${nextQuery}` : "/image", { scroll: false })

    if (!intent) return

    setPrompt(intent.prompt)
    setAttachedCommandRefs(intent.attachedRefs)
    setReferenceImages(intent.referenceImageUrls.map((url) => ({ url })))
    setReferenceImage(null)
    setEnhancePrompt(intent.enhancePrompt)
    enhancePromptSeededRef.current = true
    setSelectedModel(intent.model)
    setSelectedAspectRatio(intent.aspectRatio)
    setSelectedNumImages(intent.numImages)
    pendingAutoGenerateModelRef.current = intent.model
    setShouldAutoGenerate(true)
  }, [effectiveImageModels.length, router, searchParams])

  // Seed Enhance Prompt from account preference once (skip if a generate handoff set it).
  React.useEffect(() => {
    if (!defaultEnhancePromptReady || enhancePromptSeededRef.current) return
    if (searchParams.get("generate") === "1" && !autoGenerateHandoffConsumedRef.current) {
      return
    }
    enhancePromptSeededRef.current = true
    setEnhancePrompt(defaultEnhancePrompt)
  }, [defaultEnhancePrompt, defaultEnhancePromptReady, searchParams])

  React.useEffect(() => {
    const referenceImageUrl = searchParams.get("referenceImageUrl")
    if (!referenceImageUrl || referenceImageUrl === lastLoadedReferenceImageUrlRef.current) return
    let resolvedReferenceImageUrl: string
    try {
      resolvedReferenceImageUrl = new URL(referenceImageUrl, window.location.origin).toString()
    } catch {
      return
    }
    if (!/^https?:\/\//i.test(resolvedReferenceImageUrl)) return

    // Prefer referenceImages — InfluencerInputBox only displays that list when
    // onReferenceImagesChange is provided (singular referenceImage is ignored in the UI).
    setReferenceImages([{ url: resolvedReferenceImageUrl }])
    setReferenceImage(null)
    lastLoadedReferenceImageUrlRef.current = referenceImageUrl
  }, [searchParams])

  React.useEffect(() => {
    const sourceImageUrl = searchParams.get("sourceImageUrl")
    if (sourceImageUrl && sourceImageUrl !== lastLoadedSourceImageUrlRef.current) {
      try {
        const resolvedSourceImageUrl = new URL(sourceImageUrl, window.location.origin).toString()
        if (/^https?:\/\//i.test(resolvedSourceImageUrl)) {
          setStudioToolSourceImage({ url: resolvedSourceImageUrl })
          lastLoadedSourceImageUrlRef.current = sourceImageUrl
        }
      } catch {
        // ignore invalid URLs
      }
    }

    const sceneImageUrl = searchParams.get("sceneImageUrl")
    if (sceneImageUrl && sceneImageUrl !== lastLoadedSceneImageUrlRef.current) {
      try {
        const resolvedSceneImageUrl = new URL(sceneImageUrl, window.location.origin).toString()
        if (/^https?:\/\//i.test(resolvedSceneImageUrl)) {
          setStudioToolSceneImage({ url: resolvedSceneImageUrl })
          lastLoadedSceneImageUrlRef.current = sceneImageUrl
        }
      } catch {
        // ignore invalid URLs
      }
    }

    const characterAssetId = searchParams.get("characterAssetId")
    if (characterAssetId && characterAssetId !== lastLoadedCharacterAssetIdRef.current) {
      lastLoadedCharacterAssetIdRef.current = characterAssetId

      void fetch(`/api/assets?category=character&limit=300`)
        .then((response) => response.json())
        .then((payload: { assets?: Array<{ id: string; url: string }> }) => {
          const asset = payload.assets?.find((entry) => entry.id === characterAssetId)
          if (asset?.url) {
            setStudioToolSourceImage({ url: asset.url })
          }
        })
        .catch(() => {
          // sourceImageUrl query param is the fallback
        })
    }
  }, [searchParams])

  // When the model (or catalog) changes: keep aspect ratio if the new model supports it; else default.
  // First time we bind to a model, always apply that model's default (don't "retain" initial state).
  React.useEffect(() => {
    if (!selectedModel || effectiveImageModels.length === 0) return

    const model = effectiveImageModels.find((m) => m.identifier === selectedModel)
    if (!model) return

    const prevModel = prevModelForAspectRef.current
    prevModelForAspectRef.current = selectedModel

    if (prevModel === null) {
      setSelectedAspectRatio(getDefaultAspectRatioForModel(model))
    } else {
      setSelectedAspectRatio((current) => {
        const supported = getSupportedAspectRatios(model)
        return pickRetainedAspectRatio(current, supported) ?? getDefaultAspectRatioForModel(model)
      })
    }

    const maxImages = model.max_images ?? 1
    setSelectedNumImages((prev) => (maxImages >= 1 ? Math.min(prev, maxImages) : 1))
  }, [selectedModel, effectiveImageModels])

  React.useEffect(() => {
    setSelectedModelParameters(getQualityModelParameters(selectedModelObject))
  }, [selectedModelObject])

  type FetchHistoryOptions = { silent?: boolean; replace?: boolean }

  const fetchImageHistory = React.useCallback(async (limit = 20, opts?: FetchHistoryOptions) => {
    const silent = opts?.silent === true
    const replace = opts?.replace !== false

    historyAbortRef.current?.abort()
    const controller = new AbortController()
    historyAbortRef.current = controller
    const requestId = ++historyRequestIdRef.current

    if (!silent) {
      setIsHistoryLoading(true)
      setHistoryError(null)
    }

    try {
      const response = await fetch(`/api/generations?type=image&limit=${limit}`, {
        signal: controller.signal,
      })

      if (!response.ok) {
        throw new Error("Failed to fetch image history")
      }

      const data = await response.json()
      const generations = Array.isArray(data.generations)
        ? data.generations as Array<{
            url?: string
            model?: string | null
            prompt?: string | null
            id?: string
            tool?: string | null
            aspect_ratio?: string | null
            type?: string | null
            created_at?: string | null
            reference_image_urls?: string[]
          }>
        : []

      const imageRows = generations.reduce<ImageHistoryItem[]>((items, generation) => {
        if (typeof generation.url !== "string" || generation.url.length === 0) {
          return items
        }

        items.push({
          id: generation.id,
          url: generation.url,
          model: generation.model ?? null,
          prompt: generation.prompt ?? null,
          tool: generation.tool ?? null,
          aspectRatio: generation.aspect_ratio ?? null,
          type: generation.type ?? null,
          createdAt: generation.created_at ?? null,
          reference_image_urls: generation.reference_image_urls ?? [],
        })

        return items
      }, [])

      if (requestId === historyRequestIdRef.current) {
        if (replace) {
          setHistoryImages(imageRows)
        } else {
          setHistoryImages((prev) => mergeRemoteHistoryWithLocal(prev, imageRows))
        }

        if (!hasInitializedTabRef.current) {
          hasInitializedTabRef.current = true
          if (imageRows.length > 0) {
            setLibraryTab("history")
          }
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        return
      }

      console.error("Error fetching image history:", err)

      if (requestId === historyRequestIdRef.current && !silent) {
        setHistoryError(err instanceof Error ? err.message : "Failed to fetch image history")
      }
    } finally {
      if (requestId === historyRequestIdRef.current && !silent) {
        setIsHistoryLoading(false)
      }
    }
  }, [])

  React.useEffect(() => {
    void fetchImageHistory(20)

    return () => {
      historyAbortRef.current?.abort()
    }
  }, [fetchImageHistory])

  const fetchSavedExamples = React.useCallback(async (signal?: AbortSignal) => {
    setIsExamplesLoading(true)
    setExamplesError(null)

    try {
      const response = await fetch("/api/examples?surface=image", {
        signal,
      })

      if (!response.ok) {
        throw new Error("Failed to fetch saved examples")
      }

      const data = await response.json().catch(() => ({}))
      setSavedExamples(Array.isArray(data.examples) ? data.examples : [])
      setExamplesViewerId(typeof data.viewerId === "string" ? data.viewerId : null)
    } catch (error) {
      if (!signal?.aborted) {
        console.error("Error fetching saved examples:", error)
        setExamplesError(error instanceof Error ? error.message : "Failed to fetch saved examples")
        setSavedExamples([])
      }
    } finally {
      if (!signal?.aborted) {
        setIsExamplesLoading(false)
      }
    }
  }, [])

  React.useEffect(() => {
    const controller = new AbortController()
    void fetchSavedExamples(controller.signal)

    return () => controller.abort()
  }, [fetchSavedExamples])

  React.useEffect(() => {
    if (typeof window === "undefined") return

    const saved = window.localStorage.getItem("unican-image-column-count")
    if (!saved) return

    const parsed = Number.parseInt(saved, 10)
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 6) {
      setLibraryColumnCount(parsed)
    }
  }, [])

  React.useEffect(() => {
    if (typeof window === "undefined") return
    window.localStorage.setItem("unican-image-column-count", String(libraryColumnCount))
  }, [libraryColumnCount])

  // Handle image generation
  const handleGenerate = async (
    promptOverride?: string,
    inputSnapshot?: InfluencerInputSnapshot,
  ) => {
    // The prompt-bar character rides along as an image reference (not for studio tools,
    // which take their own source/scene images).
    const attachedRefsForRequest = withCharacterRef(
      inputSnapshot?.attachedRefs ?? attachedCommandRefs,
      selectedStudioTool ? null : activeCharacter.character,
    )
    const referenceImagesForRequest = inputSnapshot?.referenceImages ?? (
      referenceImages.length > 0 ? referenceImages : referenceImage ? [referenceImage] : []
    )

    if (!selectedStudioTool && hasVideoOrAudioAssetRefs(attachedRefsForRequest)) {
      toast.error("Video and audio assets can't be used as references for image generation.", {
        description: "Remove those @ chips or use image assets only.",
      })
      return
    }

    // Enter can be pressed in the same render as the last keystroke. Prefer
    // the input's current value in that case instead of stale parent state.
    const promptForRequest = promptOverride ?? prompt
    const mergedPrompt = buildPromptWithRefs(promptForRequest, brandRefsOnly(attachedRefsForRequest))
    const chipImageUrls = getImageAssetUrlsFromRefChips(attachedRefsForRequest)
    if (
      !selectedStudioTool &&
      !mergedPrompt.trim() &&
      chipImageUrls.length === 0 &&
      referenceImagesForRequest.length === 0
    ) {
      reportImageInputError("Please enter a prompt")
      return
    }

    let studioToolPayload: ReturnType<typeof buildStudioToolGenerationRequest> | null = null
    let resolvedStudioSourceImage = studioToolSourceImage
    let resolvedStudioSceneImage = studioToolSceneImage

    if (selectedStudioTool) {
      const validationError = validateDualReferenceSwapState(selectedStudioTool, {
        sourceImage: studioToolSourceImage,
        sceneImage: studioToolSceneImage,
      })
      if (validationError) {
        reportImageInputError(validationError.message)
        return
      }

      studioToolPayload = buildStudioToolGenerationRequest(selectedStudioTool, {
        sourceImage: studioToolSourceImage,
        sceneImage: studioToolSceneImage,
        additionalInstructions: studioToolAdditionalInstructions,
        aspectRatio: studioToolAspectRatio,
        outputTier: studioToolOutputTier,
      })
    }

    setError(null)

    // Validate reference images before adding an optimistic slot. These checks
    // are synchronous, so valid requests still appear in the grid immediately.
    const imagesToValidate = referenceImagesForRequest
    for (const refImage of imagesToValidate) {
      if (refImage.file) {
        if (!refImage.file.type.startsWith('image/')) {
          reportImageInputError('Reference images must be valid image files')
          return
        }

        const maxSize = 10 * 1024 * 1024 // 10MB
        if (refImage.file.size > maxSize) {
          reportImageInputError('Reference images are too large. Maximum size is 10MB per image.')
          return
        }
      }
    }

    // Capture the visible request immediately, before tool analysis or the
    // generation API. This makes feedback synchronous with the button press.
    let capturedPrompt = studioToolPayload
      ? studioToolPayload.prompt
      : mergedPrompt.trim()
    const capturedModel = selectedModel
    const capturedTool = studioToolPayload ? studioToolPayload.tool : "image"
    const manualRefUrls = studioToolPayload
      ? studioToolPayload.referenceImages
          .map((image) => image.url)
          .filter((url): url is string => Boolean(url))
      : referenceImagesForRequest
          .map((image) => image.url)
          .filter((url): url is string => Boolean(url))
    const capturedRefUrls = studioToolPayload
      ? manualRefUrls
      : [...new Set([...manualRefUrls, ...chipImageUrls])]
    const capturedAspectRatio = studioToolPayload
      ? studioToolPayload.aspectRatio
      : resolveAspectRatioForRequest({
          model: selectedModelObject,
          selectedAspectRatio,
          hasReferenceImages: capturedRefUrls.length > 0,
        })
    const clientRequestId = createClientRequestId()
    const optimisticPendingRequest: PendingImageRequest = {
      clientRequestId,
      startedAt: new Date().toISOString(),
      phase: "pending",
      prompt: capturedPrompt || null,
      model: capturedModel,
      tool: capturedTool,
      aspectRatio: capturedAspectRatio,
      referenceImageUrls: capturedRefUrls,
      numImages: studio?.count ?? (studioToolPayload ? studioToolPayload.numImages : Math.max(1, selectedNumImages)),
    }
    const capturedModelParameters = { ...selectedModelParameters }

    flushSync(() => {
      setPendingRequests((prev) => [optimisticPendingRequest, ...prev])
      setLibraryTab("history")
    })

    if (selectedStudioTool) {
      try {
        const [storedSource, storedScene] = await Promise.all([
          resolveAndStoreReferenceImage(studioToolSourceImage),
          resolveAndStoreReferenceImage(studioToolSceneImage),
        ])
        resolvedStudioSourceImage = storedSource
        resolvedStudioSceneImage = storedScene
      } catch (resolveError) {
        setPendingRequests((currentRequests) =>
          removeSlotByClientId(currentRequests, clientRequestId),
        )
        reportImageInputError(
          resolveError instanceof Error
            ? resolveError.message
            : "Could not prepare reference images",
        )
        return
      }

      const storedValidationError = validateDualReferenceSwapState(selectedStudioTool, {
        sourceImage: resolvedStudioSourceImage,
        sceneImage: resolvedStudioSceneImage,
      })
      if (storedValidationError) {
        setPendingRequests((currentRequests) =>
          removeSlotByClientId(currentRequests, clientRequestId),
        )
        reportImageInputError(storedValidationError.message)
        return
      }

      studioToolPayload = buildStudioToolGenerationRequest(selectedStudioTool, {
        sourceImage: resolvedStudioSourceImage,
        sceneImage: resolvedStudioSceneImage,
        additionalInstructions: studioToolAdditionalInstructions,
        aspectRatio: await resolveStudioToolAspectRatio(selectedStudioTool, {
          sourceImage: resolvedStudioSourceImage,
          sceneImage: resolvedStudioSceneImage,
          aspectRatio: studioToolAspectRatio,
        }),
        outputTier: studioToolOutputTier,
      })
    }

    if (
      selectedStudioTool?.requiresCharacterSwapAnalysis &&
      studioToolPayload &&
      resolvedStudioSourceImage &&
      resolvedStudioSceneImage
    ) {
      try {
        const hints = await fetchCharacterSwapVisionHints(
          resolvedStudioSourceImage,
          resolvedStudioSceneImage,
        )
        studioToolPayload.prompt = appendCharacterSwapVisionHints(
          studioToolPayload.prompt,
          hints,
        )
        capturedPrompt = studioToolPayload.prompt
        setPendingRequests((prev) =>
          prev.map((request) =>
            request.clientRequestId === clientRequestId
              ? { ...request, prompt: capturedPrompt || null }
              : request,
          ),
        )
      } catch (analysisError) {
        const message =
          analysisError instanceof Error
            ? analysisError.message
            : "Could not analyze character swap references"
        setPendingRequests((currentRequests) =>
          removeSlotByClientId(currentRequests, clientRequestId),
        )
        reportImageInputError(message)
        return
      }
    }

    if (selectedStudioTool?.requiresReferenceAnalysis && studioToolPayload && resolvedStudioSceneImage) {
      try {
        const analysisData = new FormData()
        if (resolvedStudioSceneImage.file) {
          analysisData.append("reference", resolvedStudioSceneImage.file)
        } else if (resolvedStudioSceneImage.url) {
          analysisData.append("referenceUrl", resolvedStudioSceneImage.url)
        }

        const analysisResponse = await fetch("/api/image/shot-recreate-analysis", {
          method: "POST",
          body: analysisData,
        })
        const analysisResult = (await analysisResponse.json()) as {
          shotRecipe?: Record<string, string>
          error?: string
        }
        if (!analysisResponse.ok || !analysisResult.shotRecipe) {
          throw new Error(analysisResult.error || "Could not analyze this shot")
        }
        studioToolPayload.prompt =
          `${studioToolPayload.prompt} Structured shot recipe JSON: ` +
          JSON.stringify(analysisResult.shotRecipe)
        capturedPrompt = studioToolPayload.prompt
        setPendingRequests((prev) =>
          prev.map((request) =>
            request.clientRequestId === clientRequestId
              ? { ...request, prompt: capturedPrompt || null }
              : request
          )
        )
      } catch (analysisError) {
        const message =
          analysisError instanceof Error
            ? analysisError.message
            : "Could not analyze this shot"
        setPendingRequests((currentRequests) =>
          removeSlotByClientId(currentRequests, clientRequestId)
        )
        reportImageInputError(message)
        return
      }
    }

    try {

      if (studio) {
        const job = await studio.generate(capturedPrompt, {images:[...referenceImagesForRequest,...chipImageUrls.filter(url=>!manualRefUrls.includes(url)).map(url=>({url}))]}, enhancePrompt)
        setPendingRequests(current=>removeSlotByClientId(current,clientRequestId))
        markCompleted((job.outputs??[]).map(output=>output.id))
        void refreshGenerationTasks()
        await fetchImageHistory(Math.max(20,job.outputs?.length??0), {silent:true,replace:false})
        return
      }
      // Create FormData for the request
      const formData = new FormData()
      const characterAssetId = searchParams.get("characterAssetId")
      if (characterAssetId) formData.append("characterAssetId", characterAssetId)
      const sourceGenerationId = searchParams.get("sourceGenerationId")
      if (sourceGenerationId) formData.append("sourceGenerationId", sourceGenerationId)
      formData.append(
        "prompt",
        studioToolPayload ? studioToolPayload.prompt : mergedPrompt.trim()
      )
      formData.append(
        "enhancePrompt",
        studioToolPayload
          ? String(studioToolPayload.enhancePrompt)
          : enhancePrompt.toString(),
      )
      
      if (selectedModel) {
        const modelForRequest = studioToolPayload?.model ?? selectedModel
        formData.append('model', modelForRequest)
      }
      
      if (studioToolPayload) {
        formData.append('aspect_ratio', studioToolPayload.aspectRatio)
        formData.append('studio_output_tier', studioToolPayload.outputTier)
        if (studioToolPayload.resolution) {
          formData.set('resolution', studioToolPayload.resolution)
        }
      } else if (capturedAspectRatio) {
        formData.append('aspectRatio', capturedAspectRatio)
        formData.append('aspect_ratio', capturedAspectRatio)
      }

      for (const [key, value] of Object.entries(capturedModelParameters)) {
        if (value == null || value === "") continue
        formData.append(key, String(value))
      }
      const waveSpeedLoras = waveSpeedLoraSlotsToPayload(qwenLoras)
      if (!studioToolPayload && capturedModel === MODEL_IDENTIFIERS.QWEN_IMAGE_21 && waveSpeedLoras.length > 0) {
        formData.append("wavespeed_loras", JSON.stringify(waveSpeedLoras))
      }
      if (
        (studioToolPayload?.model ?? capturedModel) &&
        FAL_IMAGE_MODELS_WITH_SAFETY_CHECKER_FORCED_OFF.has(studioToolPayload?.model ?? capturedModel)
      ) {
        formData.set("enable_safety_checker", "false")
      }
      
      // Add reference image files if present (supports both single and multiple)
      const baseRefImages = studioToolPayload
        ? studioToolPayload.referenceImages
        : referenceImagesForRequest
      const manualUrlSet = new Set(
        baseRefImages.map((i) => i.url).filter((u): u is string => Boolean(u))
      )
      const extraFromAssetChips: ImageUpload[] = chipImageUrls
        .filter((u) => !manualUrlSet.has(u))
        .map((url) => ({ url }))
      const imagesToUpload = [...baseRefImages, ...extraFromAssetChips]

      let resolvedImagesToUpload: ImageUpload[]
      try {
        resolvedImagesToUpload = (
          await Promise.all(imagesToUpload.map((img) => resolveReferenceImageForGeneration(img)))
        ).filter((img): img is ImageUpload => img != null)
      } catch (resolveError) {
        setPendingRequests((currentRequests) =>
          removeSlotByClientId(currentRequests, clientRequestId)
        )
        reportImageInputError(
          resolveError instanceof Error
            ? resolveError.message
            : "Could not prepare reference images",
        )
        return
      }

      await appendImageReferencesToFormData(formData, resolvedImagesToUpload)
      
      // Add number of images when > 1
      if (!studioToolPayload && selectedNumImages > 1) {
        formData.append('n', String(selectedNumImages))
      }

      const selectedTool = studioToolPayload ? studioToolPayload.tool : 'image'
      formData.append('tool', selectedTool)

      const totalRefImages = resolvedImagesToUpload.length
      console.log('Sending request with reference images:', totalRefImages, 'numImages:', selectedNumImages)
      
      const { generateImageAndWait } = await import('@/lib/generate-image-client')
      let acceptedGenerationId: string | undefined
      const result = await generateImageAndWait(
        formData,
        undefined,
        ({ generationId, predictionId }: GenerateImageAcceptedPayload) => {
          acceptedGenerationId = generationId
          setPendingRequests((prev) =>
            prev.map((request) =>
              request.clientRequestId === clientRequestId
                ? {
                    ...request,
                    phase: "generating",
                    generationId: generationId ?? request.generationId ?? null,
                    predictionId,
                  }
                : request
            )
          )
        }
      )

      const completedAt = new Date().toISOString()
      const generationIds =
        result.generationIds && result.generationIds.length > 0
          ? result.generationIds
          : acceptedGenerationId
            ? [acceptedGenerationId]
            : []
      const newItems: ImageHistoryItem[] = result.image
        ? [{
            id: generationIds[0],
            url: result.image.url,
            model: capturedModel,
            prompt: capturedPrompt || null,
            tool: capturedTool,
            aspectRatio: capturedAspectRatio,
            reference_image_urls: capturedRefUrls,
            createdAt: completedAt,
          }]
        : (result.images ?? []).map((img, index) => ({
            id: generationIds[index],
            url: img.url,
            model: capturedModel,
            prompt: capturedPrompt || null,
            tool: capturedTool,
            aspectRatio: capturedAspectRatio,
            reference_image_urls: capturedRefUrls,
            createdAt: completedAt,
          }))
      if (generationIds.length > 0) {
        markCompleted(generationIds)
      }
      setPendingRequests((currentRequests) => removeSlotByClientId(currentRequests, clientRequestId))
      setHistoryImages((currentImages) => prependUniqueHistoryItems(currentImages, newItems))
      void refreshGenerationTasks()
      void fetchImageHistory(20, { silent: true, replace: false })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate image'
      const isCredits =
        isInsufficientCreditsError(err) || isInsufficientCreditsMessage(message)
      if (!isCredits) {
        console.error('Error generating image:', err)
      }
      setPendingRequests((currentRequests) => removeSlotByClientId(currentRequests, clientRequestId))
      if (isCredits) {
        showCreditsUpsellToast({
          message,
          description: "Upgrade your plan to continue generating images",
          toastId: "image-credits-upsell",
        })
      } else if (message.includes('Concurrency limit reached')) {
        toast.error('Too many active generations', {
          description: `${message} Wait for one to finish, then try again.`,
        })
      } else {
        showImageGenerationErrorToast(message, err)
        setError(toUserFacingGenerationError(message))
      }
      void fetchImageHistory(20, { silent: true, replace: false })
    }
  }

  React.useEffect(() => {
    if (!shouldAutoGenerate) return
    if (!selectedModel) return
    if (pendingAutoGenerateModelRef.current && selectedModel !== pendingAutoGenerateModelRef.current) {
      return
    }

    pendingAutoGenerateModelRef.current = null
    setShouldAutoGenerate(false)
    void handleGenerate()
  }, [shouldAutoGenerate, selectedModel])

  const handleUseAsReference = React.useCallback(async (imageUrl: string) => {
    try {
      setReferenceImages((prev) => [...prev, { url: imageUrl }])
      setError(null)
      toast.success("Reference image added")
    } catch (err) {
      console.error("Error setting reference image:", err)
      setError("Could not set this image as reference. Please try another image.")
      toast.error("Could not add reference image")
    }
  }, [])

  const activeGenerationSlotCount = React.useMemo(
    () => pendingRequests.reduce((total, request) => total + request.numImages, 0),
    [pendingRequests],
  )

  const renderInputBox = React.useCallback((forceRowLayout: boolean) => {
    if (!selectedStudioTool) {
      return (
        <InfluencerInputBox
          forceRowLayout={forceRowLayout}
          generateButtonLayout="bar"
          showGenerateInBottomRow
          promptValue={prompt}
          onPromptChange={setPrompt}
          onAttachedRefsChange={setAttachedCommandRefs}
          referenceImage={referenceImage}
          onReferenceImageChange={setReferenceImage}
          referenceImages={referenceImages}
          onReferenceImagesChange={setReferenceImages}
          enhancePrompt={enhancePrompt}
          onEnhancePromptChange={setEnhancePrompt}
          isGenerating={isGenerating}
          activeGenerationSlotCount={activeGenerationSlotCount}
          onGenerate={handleGenerate}
          allowConcurrent={true}
          allowOptionsDuringGeneration={true}
          selectedModel={selectedModel}
          onModelChange={setSelectedModel}
          showModelSelector={true}
          imageModels={studio ? effectiveImageModels.map(m=>m.identifier===selectedModel?studio.bindModel(m):m) : effectiveImageModels}
          selectedAspectRatio={studio ? String(studio.values.aspect_ratio ?? "auto") : selectedAspectRatio}
          onAspectRatioChange={studio ? value=>studio.update("aspect_ratio",value) : setSelectedAspectRatio}
          showAspectRatioSelector={!studio || !!studio.ratios}
          isReadyOverride={studio?.ready}
          creditOverride={studio?.credits}
          hideEnhancePrompt={!!studio && !studio.needsText}
          selectedNumImages={studio?.count ?? selectedNumImages}
          onNumImagesChange={studio ? value=>studio.update("num_images",value):setSelectedNumImages}
          showNumImagesSelector
          modelParameters={studio?.nativeValues ?? selectedModelParameters}
          onModelParametersChange={studio?.onParametersChange ?? setSelectedModelParameters}
          allowedAssetTypes={["image"]}
          customControlsStart={
            <CharacterChip
              characters={activeCharacter.characters}
              character={activeCharacter.character}
              loading={activeCharacter.loading}
              onSelect={activeCharacter.selectCharacter}
              className={influencerControlPillClassName}
            />
          }
          customControlsEnd={studio?.controls ?? (
            <>
              <ViralClonerHandoffButton
                characterPreviewUrl={referenceImage?.url ?? referenceImages[0]?.url}
              />
              {showQwenLoraControl ? (
                <QwenLoraControl loras={qwenLoras} onLorasChange={setQwenLoras} />
              ) : null}
            </>
          )}
        />
      )
    }

    return (
      <ImageStudioToolInput
        tool={selectedStudioTool}
        sourceImage={studioToolSourceImage}
        sceneImage={studioToolSceneImage}
        additionalInstructions={studioToolAdditionalInstructions}
        onAdditionalInstructionsChange={setStudioToolAdditionalInstructions}
        aspectRatio={studioToolAspectRatio}
        onAspectRatioChange={setStudioToolAspectRatio}
        outputTier={studioToolOutputTier}
        onOutputTierChange={setStudioToolOutputTier}
        onSourceImageChange={setStudioToolSourceImage}
        onSceneImageChange={setStudioToolSceneImage}
        onGenerate={handleGenerate}
        isGenerating={isGenerating}
        allowConcurrent={true}
        allowOptionsDuringGeneration={true}
        selectedModel={selectedModel}
        onModelChange={setSelectedModel}
        models={effectiveImageModels}
        showModelSelector={true}
      />
    )
  }, [
    activeCharacter,
    activeGenerationSlotCount,
    studio,
    effectiveImageModels,
    enhancePrompt,
    handleGenerate,
    isGenerating,
    prompt,
    referenceImage,
    referenceImages,
    selectedAspectRatio,
    selectedModel,
    selectedModelParameters,
    selectedNumImages,
    qwenLoras,
    setQwenLoras,
    showQwenLoraControl,
    selectedStudioTool,
    studioToolAdditionalInstructions,
    studioToolAspectRatio,
    studioToolOutputTier,
    studioToolSceneImage,
    studioToolSourceImage,
  ])

  const handleRecreate = React.useCallback((image: { prompt?: string | null; url: string; referenceImageUrls?: string[] }) => {
    if (image.prompt?.trim()) {
      setPrompt(image.prompt)
      setAttachedCommandRefs([])
    }
    // Use referenceImageUrls from the generation; if none, use the main image as reference
    const refUrls = image.referenceImageUrls && image.referenceImageUrls.length > 0
      ? image.referenceImageUrls
      : [image.url]
    setReferenceImages(refUrls.map((url) => ({ url })))
    toast.success("Prompt and references copied to input")
  }, [])

  const handleReuseFailed = React.useCallback((item: Extract<GridItem, { type: "failed" }>) => {
    if (item.prompt?.trim()) {
      setPrompt(item.prompt)
      setAttachedCommandRefs([])
    }

    setReferenceImage(null)
    if (item.referenceImageUrls && item.referenceImageUrls.length > 0) {
      setReferenceImages(item.referenceImageUrls.map((url) => ({ url })))
    } else {
      setReferenceImages([])
    }

    if (item.model) {
      setSelectedModel(item.model)
    }

    if (item.aspectRatio) {
      setSelectedAspectRatio(item.aspectRatio)
    }

    if (typeof item.numImages === "number" && Number.isFinite(item.numImages)) {
      setSelectedNumImages(Math.max(1, Math.floor(item.numImages)))
    }

    if (item.modelParameters && typeof item.modelParameters === "object" && !Array.isArray(item.modelParameters)) {
      setSelectedModelParameters(item.modelParameters as ModelInputValues)
    }

    toast.success("Settings restored — edit and generate when ready")
  }, [])

  const handleHideFailed = React.useCallback(async (item: Extract<GridItem, { type: "failed" }>) => {
    try {
      const response = await fetch(`/api/generations/${item.id}`, {
        method: "DELETE",
      })
      const data = await response.json().catch(() => ({}))

      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to hide generation")
      }

      removeTasks([item.id])
      toast.success("Failed generation hidden")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to hide generation")
    }
  }, [removeTasks])

  const handleUseSavedExample = React.useCallback((
    example: SavedExample,
    promptOverride: string,
    mediaInputs?: Record<string, { file?: File; url: string }>
  ) => {
    const nextPrompt = promptOverride.trim() || example.prompt
    setPrompt(nextPrompt)
    setAttachedCommandRefs([])
    setReferenceImage(null)

    const referenceMediaOrder = example.default_settings?.reference_media_order
    let nextReferenceImages: Array<{ file?: File; url: string }> = []

    if (Array.isArray(referenceMediaOrder) && referenceMediaOrder.length > 0) {
      for (const item of referenceMediaOrder) {
        if (item && typeof item === "object") {
          if (item.type === "attachment" && typeof item.url === "string") {
            const att = example.prompt_attachments.find((a) => a.url === item.url)
            if (att) {
              nextReferenceImages.push({ url: att.url })
            } else {
              nextReferenceImages.push({ url: item.url })
            }
          } else if (item.type === "input" && typeof item.id === "string") {
            const inputMedia = mediaInputs?.[item.id]
            if (inputMedia) {
              nextReferenceImages.push(inputMedia)
            }
          }
        }
      }
    } else {
      const defaultAttachments = example.prompt_attachments
        .filter((attachment) => attachment.url.trim().length > 0)
        .map((attachment) => ({ url: attachment.url }))

      const flatMediaInputs: Array<{ file?: File; url: string }> = []
      if (mediaInputs) {
        Object.values(mediaInputs).forEach((val) => {
          if (val) flatMediaInputs.push(val)
        })
      }

      nextReferenceImages = [
        ...defaultAttachments,
        ...flatMediaInputs,
      ]
    }
    setReferenceImages(nextReferenceImages)

    const defaultModel = typeof example.default_settings.model === "string"
      ? example.default_settings.model
      : null
    if (defaultModel) {
      setSelectedModel(defaultModel)
    }

    const defaultAspectRatio = typeof example.default_settings.aspect_ratio === "string"
      ? example.default_settings.aspect_ratio
      : null
    if (defaultAspectRatio) {
      setSelectedAspectRatio(defaultAspectRatio)
    }

    const defaultNumImages = typeof example.default_settings.num_images === "number"
      ? example.default_settings.num_images
      : null
    if (defaultNumImages && Number.isFinite(defaultNumImages)) {
      setSelectedNumImages(Math.max(1, Math.floor(defaultNumImages)))
    }

    const nextModelParameters =
      example.default_settings.model_parameters &&
      typeof example.default_settings.model_parameters === "object" &&
      !Array.isArray(example.default_settings.model_parameters)
        ? (example.default_settings.model_parameters as ModelInputValues)
        : {}
    setSelectedModelParameters(nextModelParameters)
    setEnhancePrompt(example.default_settings.enhance_prompt === true)

    toast.success(`Loaded "${example.title}"`)
  }, [])

  const handleSaveExampleFromHistory = React.useCallback((imageUrl: string) => {
    const sourceImage = historyImages.find((img) => img.url === imageUrl)
    if (!sourceImage) {
      toast.error("Could not find that image in history")
      return
    }

    setSaveExampleSnapshot({
      prompt: sourceImage.prompt ?? "",
      referenceImageUrls: sourceImage.reference_image_urls ?? [],
      coverUrl: sourceImage.url,
      selectedModel: sourceImage.model ?? "",
      selectedAspectRatio: sourceImage.aspectRatio ?? "",
      selectedNumImages: 1,
      selectedModelParameters: {},
      enhancePrompt: false,
      sourceGenerationId: sourceImage.id ?? null,
    })
    setSaveExampleDialogOpen(true)
  }, [historyImages])

  const handleEditSavedExample = React.useCallback((example: SavedExample) => {
    setEditingExample(example)
    setSaveExampleSnapshot({
      prompt: example.prompt,
      referenceImageUrls: example.prompt_attachments.map((attachment) => attachment.url),
      coverUrl: example.cover_url ?? "",
      selectedModel: typeof example.default_settings.model === "string" ? example.default_settings.model : "",
      selectedAspectRatio: typeof example.default_settings.aspect_ratio === "string" ? example.default_settings.aspect_ratio : "",
      selectedNumImages: typeof example.default_settings.num_images === "number" ? example.default_settings.num_images : 1,
      selectedModelParameters: (example.default_settings.model_parameters as ModelInputValues) ?? {},
      enhancePrompt: example.default_settings.enhance_prompt === true,
      sourceGenerationId: example.source_generation_id,
    })
    setSaveExampleDialogOpen(true)
  }, [])

  const handleCreateAsset = React.useCallback((imageUrl: string, index: number) => {
    setSelectedImageForAsset({ url: imageUrl, index })
    setCreateAssetDialogOpen(true)
  }, [])

  const handleUpscale = React.useCallback(async (imageUrl: string, _index: number) => {
    setUpscalingImageUrl(imageUrl)
    try {
      const res = await fetch('/api/upscale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ media: imageUrl }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = data.error ?? data.message ?? 'Upscale failed'
        if (res.status === 402) {
          showCreditsUpsellToast({
            message: msg,
            description: "Get more credits to continue",
            toastId: "image-credits-upsell",
          })
        } else {
          toast.error(msg)
        }
        return
      }
      const outputUrl = data.imageUrl
      const sourceImageUrl =
        typeof data.sourceImageUrl === "string" && data.sourceImageUrl.length > 0
          ? data.sourceImageUrl
          : imageUrl
      if (outputUrl) {
        setHistoryImages((prev) =>
          prependUniqueHistoryItems(prev, [
            {
              id: typeof data.generationId === 'string' ? data.generationId : undefined,
              url: outputUrl,
              model: 'P-Image Upscale',
              prompt: null,
              tool: 'upscale',
              reference_image_urls: [sourceImageUrl],
            },
          ])
        )
      }
      toast.success('Upscale complete', {
        action: outputUrl
          ? { label: 'Open', onClick: () => window.open(outputUrl, '_blank') }
          : undefined,
      })
    } catch (err) {
      console.error('Upscale error:', err)
      toast.error(err instanceof Error ? err.message : 'Upscale failed')
    } finally {
      setUpscalingImageUrl(null)
    }
  }, [])

  const handleRemoveBackground = React.useCallback(async (imageUrl: string, _index: number) => {
    setRemovingBackgroundImageUrl(imageUrl)
    try {
      const response = await fetch('/api/remove-background', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageUrl }),
      })
      const data = await response.json().catch(() => ({}))

      if (!response.ok) {
        const raw = String(data.error ?? data.message ?? '')
        const msg = toUserFacingGenerationError(raw, 'Remove background failed. Please try again.')
        if (response.status === 402) {
          showCreditsUpsellToast({
            message: msg,
            description: "Remove background costs 5 credits (5¢).",
            toastId: "image-credits-upsell",
          })
        } else {
          toast.error(msg)
        }
        return
      }

      const outputUrl = data.imageUrl as string | undefined
      if (!outputUrl) {
        toast.error('Remove background failed. Please try again.')
        return
      }

      setHistoryImages((prev) =>
        prependUniqueHistoryItems(prev, [
          {
            url: outputUrl,
            model: 'remove-background',
            prompt: 'Background removed',
            tool: 'remove-background',
            type: 'image',
            reference_image_urls: [imageUrl],
          },
        ])
      )
      void fetchImageHistory(20, { silent: true, replace: false })

      toast.success('Background removed', {
        action: { label: 'Open', onClick: () => window.open(outputUrl, '_blank') },
      })
    } catch (err) {
      console.error('Remove background error:', err)
      toast.error(
        toUserFacingGenerationError(
          err instanceof Error ? err.message : '',
          'Remove background failed. Please try again.',
        ),
      )
    } finally {
      setRemovingBackgroundImageUrl(null)
    }
  }, [fetchImageHistory])

  const handleRemoveMetadata = React.useCallback(async (imageUrl: string, _index: number) => {
    setRemovingMetadataImageUrl(imageUrl)
    try {
      await stripImageMetadataAndDownload(imageUrl)
      toast.success("Metadata removed", {
        description: "Clean image downloaded.",
      })
    } catch (err) {
      console.error("Metadata removal error:", err)
      toast.error(err instanceof Error ? err.message : "Could not remove metadata")
    } finally {
      setRemovingMetadataImageUrl(null)
    }
  }, [])

  const handleDeleteImage = React.useCallback(async (id: string, _imageUrl: string, _index: number) => {
    try {
      const response = await fetch(`/api/generations/${id}`, {
        method: "DELETE",
      })
      const data = await response.json().catch(() => ({}))

      if (!response.ok) {
        throw new Error(data.error || data.message || "Failed to delete image")
      }

      setHistoryImages((prev) => prev.filter((image) => image.id !== id))
      toast.success("Image deleted")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete image")
      throw err
    }
  }, [])

  // Grid order: generating (at front) → filled (newest) → older
  // Grid order: pending requests (newest first) followed by completed history.
  const gridItems = React.useMemo((): GridItem[] => {
    const toImageData = (img: ImageHistoryItem) => ({
      ...img,
      referenceImageUrls: img.reference_image_urls ?? (img as { referenceImageUrls?: string[] }).referenceImageUrls ?? [],
    })
    const historyIds = new Set(
      historyImages
        .map((img) => img.id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    )
    const historyUrls = new Set(historyImages.map((img) => img.url))
    const generating = pendingRequests.flatMap((request) =>
      Array.from({ length: request.numImages }, (_, i) => ({
        createdAt: request.startedAt,
        item: {
          type: "generating" as const,
          id: `slot-${request.clientRequestId}-${i}`,
          phase: request.phase,
          model: request.model,
          prompt: request.prompt,
          tool: request.tool,
        },
      }))
    )
    const persisted = persistedTasks
      .filter((task) => task.type === "image" && task.status !== "completed")
      .filter((task) => !pendingRequests.some((request) => request.generationId === task.id))
      // Drop companion "pending" ghosts once the finished image is already in history.
      .filter((task) => !historyIds.has(task.id))
      .filter((task) => !(task.url != null && historyUrls.has(task.url)))
      .map((task) => ({ createdAt: task.createdAt, item: task.status === "failed"
        ? {
            type: "failed" as const,
            id: task.id,
            model: task.model,
            prompt: task.prompt,
            tool: task.tool,
            error: task.errorMessage,
            referenceImageUrls: task.referenceImageUrls,
            aspectRatio: task.aspectRatio,
            numImages: task.numImages,
            modelParameters: task.modelParameters,
          }
        : { type: "generating" as const, id: task.id, phase: "generating" as const, model: task.model, prompt: task.prompt, tool: task.tool } }))
    const completed = historyImages.map((img) => ({ createdAt: img.createdAt, item: { type: "image" as const, data: toImageData(img) } }))
    return [...generating, ...persisted, ...completed]
      .sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""))
      .map((entry) => entry.item)
  }, [historyImages, pendingRequests, persistedTasks])

  const openFanvueAction = React.useCallback((mode: FanvueImageActionMode, imageUrl: string) => {
    setFanvueActionMode(mode)
    setFanvueActionImageUrl(imageUrl)
    setFanvueActionOpen(true)
  }, [])

  const fanvueActions = React.useMemo(
    () =>
      showFanvueContentActions
        ? {
            onSendToVault: (imageUrl: string) => openFanvueAction("vault", imageUrl),
            onCreatePost: (imageUrl: string) => openFanvueAction("post", imageUrl),
          }
        : undefined,
    [openFanvueAction, showFanvueContentActions]
  )

  const renderHistoryGrid = () => {
    const hasImages = historyImages.length > 0
    const hasItems = gridItems.length > 0

    if (hasItems || isHistoryLoading) {
      return (
        <ImageGrid
          items={gridItems}
          isLoadingSkeleton={isHistoryLoading && !hasImages && !isGenerating}
          onUseAsReference={(imageUrl) => {
            void handleUseAsReference(imageUrl)
          }}
          onEdit={(imageUrl) => {
            setImageEditorUrl(imageUrl)
            setImageEditorOpen(true)
          }}
          onRecreate={handleRecreate}
          onReuseFailed={handleReuseFailed}
          onHideFailed={handleHideFailed}
          onCreateAsset={handleCreateAsset}
          onUpscale={handleUpscale}
          onRemoveBackground={handleRemoveBackground}
          onRemoveMetadata={handleRemoveMetadata}
          onDelete={handleDeleteImage}
          onSaveExample={handleSaveExampleFromHistory}
          upscalingImageUrl={upscalingImageUrl}
          removingBackgroundImageUrl={removingBackgroundImageUrl}
          removingMetadataImageUrl={removingMetadataImageUrl}
          showColumnSlider={false}
          columnCount={libraryColumnCount}
          fanvueActions={fanvueActions}
        />
      )
    }

    if (error) {
      return (
        <Card className="flex h-full flex-col border-border/60 bg-card/70">
          <CardContent className="flex flex-1 flex-col items-center justify-center p-8">
            <p className="mb-4 text-destructive">{error}</p>
            <Button onClick={() => void handleGenerate()} variant="default">
              Try Again
            </Button>
          </CardContent>
        </Card>
      )
    }

    return (
      <InfluencerShowcaseCard
        tool_title=""
        title=""
        highlightedTitle="Image Generation"
        description="Create stunning images using state-of-the-art AI models."
        steps={[
          {
            mediaPath: "/hero_showcase_images/image_generation.png",
            title: "CHOOSE REFERENCE IMAGE (OPTIONAL)",
            description: "Use a reference image to guide the generation process.",
          },
          {
            mediaPath: "/hero_showcase_images/image_generation.png",
            title: "GENERATE PERSONALIZED INFLUENCER",
            description: "Get your personalized influencer content and captions",
          },
        ]}
      />
    )
  }

  const renderExamplesGrid = () => {
    return (
      <div className="h-full min-h-0 overflow-auto px-2 pb-4 sm:px-3 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        <SavedExamplesGallery
          examples={savedExamples}
          isLoading={isExamplesLoading}
          columnCount={libraryColumnCount}
          onUseExample={handleUseSavedExample}
          onEditExample={examplesViewerId ? (example) => example.creator_id === examplesViewerId && handleEditSavedExample(example) : undefined}
        />
      </div>
    )
  }

  const renderLibrarySurface = () => {
    return (
      <Tabs value={libraryTab} onValueChange={(value) => setLibraryTab(value as "history" | "examples")} className="flex h-full min-h-0 flex-col gap-0">
        <div className="mx-2 mb-2 flex flex-wrap items-center justify-between gap-3 px-1 py-1 sm:mx-4 sm:mb-3">
          <TabsList
            variant="default"
            className={cn(
              "h-auto p-0.5 rounded-full gap-0.5",
              "border border-border/65 bg-muted/95",
              "shadow-[inset_0_2px_6px_rgba(0,0,0,0.10),inset_0_1px_2px_rgba(0,0,0,0.06),inset_0_-1px_1px_rgba(255,255,255,0.35)]",
              "dark:border-border/45 dark:bg-muted/55",
              "dark:shadow-[inset_0_2px_12px_rgba(0,0,0,0.55),inset_0_1px_2px_rgba(0,0,0,0.45),inset_0_-1px_0_rgba(255,255,255,0.04)]"
            )}
          >
            <TabsTrigger
              value="history"
              className={cn(
                "rounded-full px-4 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground border border-transparent transition-[color,box-shadow,border-color,background-color] hover:text-foreground",
                "data-active:border-border/80 data-active:bg-background data-active:text-foreground data-active:shadow-sm",
                "dark:data-active:border-border/60 dark:data-active:bg-card/90"
              )}
            >
              History
            </TabsTrigger>
            <TabsTrigger
              value="examples"
              className={cn(
                "rounded-full px-4 py-1 text-xs font-medium uppercase tracking-wide text-muted-foreground border border-transparent transition-[color,box-shadow,border-color,background-color] hover:text-foreground",
                "data-active:border-border/80 data-active:bg-background data-active:text-foreground data-active:shadow-sm",
                "dark:data-active:border-border/60 dark:data-active:bg-card/90"
              )}
            >
              Examples
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-3 sm:gap-4">
            <label className="whitespace-nowrap text-xs font-medium text-muted-foreground sm:text-sm">
              Columns: <span className="text-primary">{libraryColumnCount}</span>
            </label>
            <Slider
              value={[libraryColumnCount]}
              onValueChange={(value) => setLibraryColumnCount(value[0])}
              min={1}
              max={6}
              step={1}
              className="w-24 sm:w-32"
            />
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">
          {libraryTab === "history" ? renderHistoryGrid() : renderExamplesGrid()}
        </div>
      </Tabs>
    )
  }

  const isRowLayout = layoutMode === "row"

  return (
    <div className={cn(
      "h-screen bg-background overflow-hidden flex flex-col pt-[60px]",
      isRowLayout ? "px-0 pb-0" : "pb-4 px-4 sm:pb-6 sm:px-6 md:pb-12 md:px-12"
    )}>
      <div className={cn(
        "mx-auto overflow-hidden flex-1 min-h-0 flex flex-col",
        isRowLayout ? "w-full pt-0" : "max-w-7xl pt-0"
      )}>
        <GeneratorLayout layoutMode={layoutMode} className="h-full flex-1 min-h-0">
          {isRowLayout ? (
            // Row layout: Full-screen grid fills entire screen excluding header with left history column
            <>
              <div className="flex h-full w-full">
                {/* Left History Column - Centered vertically */}
                {/* Temporarily disabled
                <div className="w-32 h-full flex items-center justify-center p-4">
                  <GenerationHistoryColumn
                    images={historyImages}
                    isGenerating={isGenerating}
                    generatingCount={selectedNumImages}
                    isLoadingSkeleton={isHistoryLoading && historyImages.length === 0}
                    maxItems={20}
                    className="w-full"
                  />
                </div>
                */}

                {/* Main Content - Full-screen grid fills entire screen excluding header and history column */}
                <div className="flex-1 w-full h-full overflow-hidden pb-0">
                  {renderLibrarySurface()}
                </div>
              </div>

              {/* Fixed Bottom Panel - Prompt Box (always visible) */}
              <div
                className="pointer-events-none fixed bottom-0 left-0 z-50 p-4 transition-[right] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] sm:p-6"
                style={fixedPromptPanelStyle}
              >
                <div className="pointer-events-none max-w-7xl mx-auto flex justify-center">
                  <div className="pointer-events-auto w-full max-w-sm sm:max-w-lg lg:max-w-4xl space-y-3">
                    {renderInputBox(true)}
                  </div>
                </div>
              </div>
            </>
          ) : (
            // Column layout: Side by side on desktop, stacked on mobile with left history column
            <>
              <div className="flex h-full w-full gap-4">
                {/* Left History Column - Hidden on mobile, Centered vertically */}
                {/* Temporarily disabled
                <div className="hidden lg:flex w-32 h-full items-center">
                  <GenerationHistoryColumn
                    images={historyImages}
                    isGenerating={isGenerating}
                    generatingCount={selectedNumImages}
                    isLoadingSkeleton={isHistoryLoading && historyImages.length === 0}
                    maxItems={20}
                    className="w-full"
                  />
                </div>
                */}

                {/* Main Content */}
                <div className="w-full flex-1 min-h-0 lg:pb-0">
                  <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-4 sm:gap-6 lg:gap-12 h-full">
                    {/* Left Panel - Prompt Box (hidden on mobile, shown on desktop) */}
                    <div className="hidden lg:block lg:sticky lg:top-0 h-fit">
                      <div className="flex justify-center">
                        <div className="w-full max-w-[520px] space-y-3">
                          {renderInputBox(false)}
                        </div>
                      </div>
                    </div>

                    {/* Right Panel - Showcase (full-screen grid) */}
                    <div className="w-full h-full overflow-hidden">
                      {renderLibrarySurface()}
                    </div>
                  </div>
                </div>
              </div>

              {/* Fixed Bottom Panel - Prompt Box (mobile only) */}
              <div
                className="pointer-events-none fixed bottom-0 left-0 z-50 p-4 transition-[right] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] sm:p-6 lg:hidden"
                style={fixedPromptPanelStyle}
              >
                <div className="pointer-events-none max-w-7xl mx-auto flex justify-center">
                  <div className="pointer-events-auto w-full max-w-sm sm:max-w-lg lg:max-w-4xl">
                    {renderInputBox(false)}
                  </div>
                </div>
              </div>
            </>
          )}
        </GeneratorLayout>
      </div>

      {/* Create Asset Dialog */}
      {selectedImageForAsset && (
        <CreateAssetDialog
          open={createAssetDialogOpen}
          onOpenChange={(open) => {
            setCreateAssetDialogOpen(open)
            if (!open) {
              setSelectedImageForAsset(null)
            }
          }}
          initial={{
            title: `Generated Image ${selectedImageForAsset.index + 1}`,
            url: selectedImageForAsset.url,
            assetType: "image",
          }}
          onSaved={() => {
            setSelectedImageForAsset(null)
          }}
        />
      )}

      <SaveExampleDialog
        open={saveExampleDialogOpen}
        onOpenChange={(open) => {
          setSaveExampleDialogOpen(open)
          if (!open) {
            setSaveExampleSnapshot(null)
            setEditingExample(null)
          }
        }}
        snapshot={saveExampleSnapshot}
        existingExample={editingExample}
        onSaved={() => {
          void fetchSavedExamples()
        }}
      />

      <ImageEditorDialog
        open={imageEditorOpen}
        onOpenChange={(open) => {
          setImageEditorOpen(open)
          if (!open) {
            setImageEditorUrl(null)
          }
        }}
        initialImage={imageEditorUrl ?? undefined}
        onSave={(editedImageUrl) => {
          const originalItem = historyImages.find((img) => img.url === imageEditorUrl)
          const newItem: ImageHistoryItem = {
            id: `edit-${Date.now()}`,
            url: editedImageUrl,
            model: originalItem?.model ?? null,
            prompt: originalItem?.prompt ?? "Edited Image",
            tool: "image_editing",
            aspectRatio: originalItem?.aspectRatio ?? null,
            createdAt: new Date().toISOString(),
            reference_image_urls: originalItem?.url ? [originalItem.url] : [],
          }

          setHistoryImages((prev) => prependUniqueHistoryItems(prev, [newItem]))

          toast.success("Image saved", {
            description: "Your edited image has been saved.",
          })

          // Trigger local download
          void (async () => {
            try {
              const res = await fetch(editedImageUrl)
              const blob = await res.blob()
              const blobUrl = URL.createObjectURL(blob)
              const a = document.createElement("a")
              a.href = blobUrl
              a.download = `edited-${Date.now()}.png`
              document.body.appendChild(a)
              a.click()
              document.body.removeChild(a)
              URL.revokeObjectURL(blobUrl)
            } catch (err) {
              console.error("Failed to download image:", err)
            }
          })()
        }}
      />

      {showFanvueContentActions ? (
        <FanvueImageActionDialog
          open={fanvueActionOpen}
          onOpenChange={setFanvueActionOpen}
          mode={fanvueActionMode}
          imageUrl={fanvueActionImageUrl}
        />
      ) : null}
    </div>
  )
}

export default function ImagePage() {
  return (
    <React.Suspense fallback={null}>
      <ImagePageContent />
    </React.Suspense>
  )
}
