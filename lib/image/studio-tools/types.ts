import type { ImageUpload } from "@/components/shared/upload/photo-upload"
import type { StudioToolOutputTier } from "./pricing"

export type ImageStudioToolInputKind = "dual-reference-swap" | "standard"

export interface ImageStudioReferenceSlot {
  key: string
  label: string
  description?: string
}

export interface ImageStudioToolDefinition {
  id: string
  uiModelIdentifier: `custom/${string}`
  baseModelIdentifier: string
  name: string
  description: string
  historyToolTag: string
  canonicalPrompt: string
  generation: {
    aspectRatio: string
    numImages: number
    enhancePrompt: boolean
    resolution?: string
  }
  referenceSlots: ImageStudioReferenceSlot[]
  inputKind: ImageStudioToolInputKind
  /** Shot Recreate: analyze scene image and append structured JSON to the prompt. */
  requiresReferenceAnalysis?: boolean
  /** Character Swap: analyze both references and append short vision hints to the prompt. */
  requiresCharacterSwapAnalysis?: boolean
  includeSceneReferenceInGeneration?: boolean
  /** Which reference decides the output size when aspect ratio is Auto. */
  aspectFollows: "source" | "scene"
  icon?: "product" | string
}

export interface DualReferenceSwapToolState {
  sourceImage: ImageUpload | null
  sceneImage: ImageUpload | null
  /** Optional short refinements appended to the tool's canonical prompt. */
  additionalInstructions?: string
  /** Aspect ratio picked in the UI; "match_input_image" (Auto) keeps the tool default. */
  aspectRatio?: string
  /** 1K = as generated, 4K = auto-upscaled. */
  outputTier?: StudioToolOutputTier
}

export interface ImageStudioToolGenerationRequest {
  prompt: string
  tool: string
  model: string
  aspectRatio: string
  numImages: number
  enhancePrompt: boolean
  resolution?: string
  outputTier: StudioToolOutputTier
  referenceImages: ImageUpload[]
}
