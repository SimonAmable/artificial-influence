import {
  modes,
  defaults,
  visible,
  quote,
  type Inputs,
  type Mode,
} from "./media-modes"
import type { Model } from "./types/models"

export const studioModels = modes.filter((m) => m.mode.startsWith("text-to-"))
export const speechModels = studioModels.filter((m) => m.kind === "audio")
export function studioModel(id?: string | null) {
  return studioModels.find((m) => m.id === id)
}
export function family(base: Mode) {
  return modes.filter((m) => m.name === base.name && m.kind === base.kind)
}
const descriptions: Record<string, string> = {
  "Nano Banana 3": "Create and edit images up to 8K.",
  "Kling Image V4": "Generate single images, series or long layouts.",
  "Seedream 5.5": "Create, edit and separate images into layers.",
  HappyWan: "Animate a frame, edit a clip or extend it.",
  "HappyWan Prime": "Direct motion with images, video and audio.",
  "Seedance 2.5 Flash": "Animate frames or edit and extend a reference video.",
  "Muse Image 2": "Create detailed images and graphics from a prompt, up to 10 at once.",
  "Muse Video 2": "Generate videos with sound from text, images, or reference clips.",
}
export function withStudioModels(original: Model[], kind: "image" | "video") {
  if (!original.length) return original
  const additions = studioModels
    .filter((m) => m.kind === kind)
    .map((base): Model => {
      const last = family(base).some((m) =>
        m.fields.some((f) => f.key === "end_image_url"),
      )
      return {
        id: base.id,
        identifier: base.id,
        name: base.name,
        description:
          descriptions[base.name] ??
          (kind === "image"
            ? "Create and edit detailed images up to 4K."
            : "Generate video with sound up to 4K."),
        type: kind,
        provider: "fal",
        is_active: true,
        model_cost: quote(base, defaults(base)),
        parameters: { parameters: [] },
        created_at: "2026-12-12",
        updated_at: "2026-12-12",
        supports_reference_image: true,
        supports_reference_video: kind === "video",
        supports_first_frame: kind === "video",
        supports_last_frame: last,
        supports_reference_audio: kind === "video",
        aspect_ratios: ["auto"],
        default_aspect_ratio: "auto",
      }
    })
  const existing = original.filter(
    (m) => !additions.some((a) => a.identifier === m.identifier),
  )
  // Keep the established default and tool positions.
  const first = existing.findIndex((m) => !m.identifier.startsWith("custom/"))
  existing.splice(Math.max(0, first + 1), 0, ...additions)
  return existing
}
export type Attachment = { url?: string | null; file?: File | null }
export type References = {
  images?: Attachment[]
  videos?: Attachment[]
  audio?: Attachment[]
  end?: Attachment | null
}
export function resolveMode(base: Mode, choice: string, refs: References) {
  const options = family(base)
  const explicit = options.find((m) => m.id === choice)
  if (explicit) return explicit
  const n = refs.images?.length ?? 0
  const clips = refs.videos?.length ?? 0
  const audio = refs.audio?.length ?? 0
  let next = base
  if (base.kind === "image" && n)
    next =
      options.find((m) =>
        ["edit", "edit-image", "image-to-image"].includes(m.mode),
      ) ?? base
  if (base.kind === "video") {
    const target =
      clips === 1 && !n && !audio && base.name.startsWith("HappyWan")
        ? "edit-video"
        : clips && base.name.startsWith("Muse")
          ? "video-to-video"
        : clips || audio || n > 1
          ? "reference-to-video"
          : n || refs.end
            ? "image-to-video"
            : "text-to-video"
    next = options.find((m) => m.mode === target) ?? base
  }
  return next
}
export function prepareMode(
  mode: Mode,
  settings: Inputs,
  text: string,
  refs: References,
) {
  const fields = mode.fields
  const has = (key: string) => fields.some((f) => f.key === key)
  const input: Inputs = defaults(mode)
  for (const f of fields)
    if (settings[f.key] != null) input[f.key] = settings[f.key]
  if (has("prompt")) input.prompt = text.trim()
  if (has("text")) input.text = text.trim()
  const add = (items: Attachment[], keys: string[]) => {
    const remaining = [...items]
    for (const key of keys) {
      if (!has(key) || !remaining.length) continue
      if (key.endsWith("urls"))
        input[key] = [
          ...remaining.splice(0),
          ...(Array.isArray(input[key]) ? input[key] : []),
        ]
      else if (!input[key]) input[key] = remaining.shift()
    }
    if (remaining.length)
      throw new Error(
        "This mode can’t use all attached references. Switch to Auto or remove extra files.",
      )
  }
  add(refs.images ?? [], [
    "start_image_url",
    "image_url",
    "image_urls",
    "reference_image_urls",
  ])
  add(refs.videos ?? [], ["video_url", "video_urls", "reference_video_urls"])
  add(refs.audio ?? [], ["audio_url", "audio_urls", "reference_audio_urls"])
  if (refs.end) add([refs.end], ["end_image_url"])
  for (const f of fields) if (!visible(f, input)) delete input[f.key]
  return input
}
