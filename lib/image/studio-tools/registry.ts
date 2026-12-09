import type { Model } from "@/lib/types/models"
import { hasUnicanMediaTools, isIdentitySwapTool } from "@/lib/product/media-tools"
import { CHARACTER_SWAP_TOOL } from "./character-swap"
import { FACE_SWAP_TOOL } from "./face-swap"
import { OUTFIT_SWAP_TOOL } from "./outfit-swap"
import { POSE_RECREATE_TOOL } from "./pose-recreate"
import { SHOT_RECREATE_TOOL } from "./shot-recreate"
import type { ImageStudioToolDefinition } from "./types"

const ALL_IMAGE_STUDIO_TOOLS = [
  CHARACTER_SWAP_TOOL,
  FACE_SWAP_TOOL,
  OUTFIT_SWAP_TOOL,
  POSE_RECREATE_TOOL,
  SHOT_RECREATE_TOOL,
] as const

export const IMAGE_STUDIO_TOOLS = ALL_IMAGE_STUDIO_TOOLS.filter(
  (tool) => hasUnicanMediaTools || !isIdentitySwapTool(tool.uiModelIdentifier),
)

const TOOLS_BY_UI_MODEL = new Map<string, ImageStudioToolDefinition>(
  IMAGE_STUDIO_TOOLS.map((tool) => [tool.uiModelIdentifier, tool]),
)

const TOOLS_BY_ID = new Map<string, ImageStudioToolDefinition>(
  IMAGE_STUDIO_TOOLS.map((tool) => [tool.id, tool]),
)

export function getStudioToolByUiModel(identifier: string): ImageStudioToolDefinition | null {
  return TOOLS_BY_UI_MODEL.get(identifier) ?? null
}

export function getStudioToolById(id: string): ImageStudioToolDefinition | null {
  return TOOLS_BY_ID.get(id) ?? null
}

export function isStudioToolUiModel(identifier: string): boolean {
  return TOOLS_BY_UI_MODEL.has(identifier)
}

export function resolveBackendModelIdentifier(uiModelIdentifier: string): string {
  const tool = getStudioToolByUiModel(uiModelIdentifier)
  return tool?.baseModelIdentifier ?? uiModelIdentifier
}

export function injectStudioToolsIntoModels(models: Model[]): Model[] {
  if (models.length === 0) return models

  const injected = models.filter((model) => hasUnicanMediaTools || !isIdentitySwapTool(model.identifier))

  for (const tool of IMAGE_STUDIO_TOOLS) {
    if (injected.some((model) => model.identifier === tool.uiModelIdentifier)) {
      continue
    }

    const baseModel = models.find((model) => model.identifier === tool.baseModelIdentifier)
    if (!baseModel) continue

    injected.push({
      ...baseModel,
      id: `ui-${tool.uiModelIdentifier}`,
      identifier: tool.uiModelIdentifier,
      name: tool.name,
      description: tool.description,
    })
  }

  return injected
}
