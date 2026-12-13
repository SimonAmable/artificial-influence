import type { ParameterDefinition } from "@/lib/types/models"
import { getModelParameters } from "@/lib/constants/models"
import { buildVideoModelParameters } from "@/lib/utils/video-model-parameters"

export function modelOptionsSchema(model: Record<string, unknown>) {
  const parameters = model.parameters as { parameters?: ParameterDefinition[] } | null
  const identifier = String(model.identifier)
  const definitions = model.type === "video" ? buildVideoModelParameters({ identifier, parameters: parameters || undefined, duration_options: model.duration_options as number[] | undefined, supports_first_frame: Boolean(model.supports_first_frame), supports_last_frame: Boolean(model.supports_last_frame) }) : parameters?.parameters || getModelParameters(identifier)
  const properties: Record<string, Record<string, unknown>> = {}
  for (const parameter of definitions) {
    if (["prompt", "model", "image", "video", "first_frame_image", "last_frame_image", "reference_image", "reference_video", "reference_audio"].includes(parameter.name)) continue
    properties[parameter.name] = {
      type: parameter.type, description: parameter.description || parameter.label,
      ...(parameter.default != null ? { default: parameter.default } : {}),
      ...("enum" in parameter && parameter.enum ? { enum: parameter.enum } : {}),
      ...("min" in parameter && parameter.min !== undefined ? { minimum: parameter.min } : {}),
      ...("max" in parameter && parameter.max !== undefined ? { maximum: parameter.max } : {}),
    }
  }
  if (Array.isArray(model.aspect_ratios) && model.aspect_ratios.length) properties.aspect_ratio = { type: "string", enum: model.aspect_ratios, ...(model.default_aspect_ratio ? { default: model.default_aspect_ratio } : {}) }
  if (model.type === "image") properties.num_outputs = { type: "integer", minimum: 1, maximum: typeof model.max_images === "number" ? Math.max(1, model.max_images) : 1, default: 1 }
  return { type: "object", properties, additionalProperties: false }
}
