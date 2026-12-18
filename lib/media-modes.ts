import catalog from "./media-modes.json"

export type Field = {
  key: string
  type: string
  choices?: (string | number)[]
  initial?: unknown
  required?: boolean
  min?: number
  max?: number
  help?: string
  /** Sent with its initial value but not shown as a control. */
  hidden?: boolean
}
export type Mode = {
  id: string
  name: string
  kind: string
  mode: string
  fields: Field[]
}
export const modes: Mode[] = catalog
export type Inputs = Record<string, unknown>
export const isFile = (field: Field) => /_urls?$/.test(field.key)
export function defaults(mode: Mode) {
  return Object.fromEntries(
    mode.fields.filter((f) => f.initial != null).map((f) => [f.key, f.initial]),
  )
}
export function visible(field: Field, input: Inputs) {
  if (
    input.task === "editing" &&
    ["duration", "aspect_ratio"].includes(field.key)
  )
    return false
  if (input.task === "extension" && field.key === "aspect_ratio") return false
  if (field.key === "series_amount") return input.result_type === "series"
  if (field.key === "num_images") return input.result_type !== "series"
  return true
}
export function validate(mode: Mode, raw: Inputs, uploadPrefix: string) {
  if (Object.keys(raw).some((key) => !mode.fields.some((f) => f.key === key)))
    throw new Error("Check the options for this mode.")
  const input: Inputs = {}
  for (const f of mode.fields) {
    if (!visible(f, raw)) continue
    const v = raw[f.key] ?? f.initial
    const invalid = () => {
      throw new Error("Check " + f.key.replaceAll("_", " "))
    }
    if (v == null || v === "") {
      if (f.required) invalid()
      continue
    }
    if (f.choices) {
      if (!f.choices.some((c) => c === v)) invalid()
    } else if (f.type === "boolean") {
      if (typeof v !== "boolean") invalid()
    } else if (f.type === "array") {
      if (
        !Array.isArray(v) ||
        v.length < (f.min ?? 1) ||
        v.length > (f.max ?? 14) ||
        v.some((x) => typeof x !== "string" || !x.trim() || x.length > 2048)
      )
        invalid()
    } else if (f.type === "string") {
      if (typeof v !== "string" || !v.trim() || v.length > (f.max ?? 10000))
        invalid()
    } else if (
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      (f.type === "integer" && !Number.isSafeInteger(v)) ||
      v < (f.min ?? -2147483648) ||
      v > (f.max ?? 2147483647)
    )
      invalid()
    if (isFile(f)) {
      for (const url of Array.isArray(v) ? v : [v]) {
        if (
          typeof url !== "string" ||
          !url.startsWith(uploadPrefix) ||
          !/^[-\w.]+$/.test(url.slice(uploadPrefix.length)) ||
          url.includes("..")
        )
          invalid()
      }
    }
    input[f.key] = v
  }
  if (mode.mode === "reference-to-video") {
    const total = (key: string) =>
      Array.isArray(input[key]) ? input[key].length : 0
    const files =
      total("image_urls") + total("audio_urls") + total("video_urls")
    if (mode.name.startsWith("FLUX") && files > 8)
      throw new Error("Use up to eight references in total.")
    if (
      mode.name.startsWith("Seedance") &&
      (total("image_urls") > 10 ||
        total("audio_urls") > 5 ||
        total("video_urls") > 5)
    )
      throw new Error("Use up to ten images, five videos and five audio clips.")
    if (
      !Object.keys(input).some((k) => /(image|video)_urls$/.test(k)) &&
      !(mode.name.startsWith("FLUX") && files)
    )
      throw new Error("Add a reference image or video.")
    if (
      ["editing", "extension"].includes(String(input.task)) &&
      !input.video_urls
    )
      throw new Error("Add a source video.")
  }
  if (
    mode.id.startsWith("google/") &&
    mode.fields.some((f) => f.key === "num_images")
  )
    input.limit_generations = true
  return input
}

// Retail credits, shared by the picker and server. Auto-length video is disabled.
/** The mode prices below were set when 1 credit was 5¢. Credits are now 1¢. */
const LEGACY_CREDIT_SCALE = 5

/** Credits a mode run costs (1 credit = 1¢). */
export function quote(mode: Mode, input: Inputs) {
  return LEGACY_CREDIT_SCALE * quoteLegacyCredits(mode, input)
}

function quoteLegacyCredits(mode: Mode, input: Inputs) {
  const resolution = String(input.resolution ?? "").toLowerCase()
  const count = (key: string) =>
    Array.isArray(input[key]) ? input[key].length : 0
  if (mode.kind === "video") {
    const rate = mode.name.startsWith("FLUX")
      ? mode.name.endsWith("Fast")
        ? 6
        : 8
      : mode.name.startsWith("Seedance")
        ? 12
        : mode.name.startsWith("Muse")
          ? 3
          : 5
    const scale =
      (
        {
          "480p": 0.75,
          "720p": 1,
          "1080p": 2,
          "1440p": 3,
          "2160p": 5,
        } as Record<string, number>
      )[resolution] ?? 1
    const seconds =
      mode.mode === "edit-video" || input.task === "editing"
        ? 30
        : Number(input.duration || 5)
    // Input clips are billed per second; Muse and Seedance count each one as a 5-second clip.
    const perClip =
      mode.name.startsWith("Muse") || mode.name.startsWith("Seedance") ? 5 : 15
    const references =
      count("reference_video_urls") +
      count("video_urls") +
      (input.video_url ? 1 : 0)
    return Math.ceil(rate * scale * (seconds + perClip * references))
  }
  if (mode.kind === "audio") {
    if (input.video_url) return mode.mode === "video-dubbing" ? 90 : 135
    if (mode.mode === "stem-separation") return 25
    const blocks = Math.max(
      1,
      Math.ceil(String(input.text || input.prompt || "").length / 1000),
    )
    return (
      blocks *
      (mode.mode === "text-to-audio" ? 24 : mode.name.endsWith("Plus") ? 5 : 3)
    )
  }
  const n =
    mode.mode === "upsample"
      ? Math.max(1, count("image_urls"))
      : Number(
          input.result_type === "series"
            ? input.series_amount
            : (input.num_images ?? input.num_layers ?? input.max_images ?? 1),
        )
  const base =
    mode.mode === "long-image"
      ? 26
      : mode.name.startsWith("Kling")
        ? 7
        : mode.name.startsWith("Muse")
          ? 1
          : mode.name.endsWith("Fast")
            ? 2
            : mode.name.startsWith("Nano")
              ? 2
              : 4
  return Math.ceil(
    n *
      base *
      (resolution === "8k"
        ? 5
        : resolution === "4k"
          ? 2.5
          : resolution === "2k" && !mode.name.startsWith("Kling")
            ? 1.5
            : 1),
  )
}
