"use client"
import { useState } from "react"
import type {
  Model,
  ModelInputValues,
  ParameterDefinition,
} from "@/lib/types/models"
import { influencerControlPillClassName } from "@/components/tools/influencer/animated-control-item"
import {
  PromptControlMenuContent,
  PromptControlMenuGroup,
  PromptControlMenuItem,
} from "@/components/tools/influencer/prompt-control-menu"
import { ChevronDown, SlidersHorizontal, Paperclip } from "lucide-react"
import { toast } from "sonner"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Select, SelectTrigger } from "@/components/ui/select"
import { uploadFileToSupabase } from "@/lib/canvas/upload-helpers"
import {
  isFile,
  quote,
  visible,
  defaults,
  type Inputs,
  type Field,
  type Mode,
} from "@/lib/media-modes"
import {
  studioModel,
  resolveMode,
  family,
  prepareMode,
  type References,
  type Attachment,
} from "@/lib/studio-modes"

const title = (key: string) =>
  key
    .replace(/_urls?$/, "")
    .replace(/[-_]/g, " ")
    .replace(/^./, (v) => v.toUpperCase())
const pill =
  influencerControlPillClassName +
  " inline-flex gap-1.5 items-center justify-center"
const control =
  "mt-1 block w-full rounded-xl border border-border bg-background p-2 text-sm text-foreground"
const short: Record<string, string> = {
  "reference-to-video": "References",
  "image-to-video": "Frames",
  "text-to-video": "Text",
  "text-to-image": "Text",
  "edit-video": "Edit",
  "extend-video": "Extend",
  "image-to-image": "Edit",
  "edit-image": "Edit",
  "text-to-speech": "Speech",
}
type Job = {
  status: string
  urls: string[]
  id: string
  outputs?: { url: string; type: string; id: string }[]
}
async function storeAttachment(item: Attachment | File) {
  let file = item instanceof File ? item : item.file
  if (!file && !(item instanceof File) && item.url) {
    if (
      item.url.startsWith(
        process.env.NEXT_PUBLIC_SUPABASE_URL +
          "/storage/v1/object/public/public-bucket/",
      ) &&
      item.url.includes("/user-uploads/") &&
      !item.url.includes("?")
    )
      return item.url
    const response = await fetch(item.url)
    if (!response.ok)
      throw new Error("Could not load this reference. Reattach the file.")
    const blob = await response.blob()
    file = new File(
      [blob],
      "reference." + (blob.type.split("/")[1]?.split(";")[0] || "bin"),
      { type: blob.type },
    )
  }
  if (!file) throw new Error("Please reattach your reference.")
  const result = await uploadFileToSupabase(file, "uploads", {
    maxSizeBytes: 200 * 1024 * 1024,
  })
  if (!result) throw new Error("Reference upload failed. Please try again.")
  return result.url
}
async function run(mode: Mode, values: Inputs, enhance: boolean) {
  const input = { ...values }
  for (const f of mode.fields) {
    const value = input[f.key]
    if (f.required && (value == null || value === ""))
      throw new Error("Add " + title(f.key).toLowerCase() + " to continue.")
    if (!isFile(f) || !value) continue
    if (Array.isArray(value) && value.length > (f.max ?? 14))
      throw new Error("Too many " + title(f.key).toLowerCase() + " files.")
  }
  for (const f of mode.fields) {
    const value = input[f.key]
    if (!isFile(f) || !value) continue
    if (Array.isArray(value)) {
      const urls = []
      for (const item of value) urls.push(await storeAttachment(item))
      input[f.key] = urls
    } else input[f.key] = await storeAttachment(value as Attachment | File)
  }
  const response = await fetch("/api/media-modes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: mode.id, input, enhance }),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || "Generation failed.")
  window.dispatchEvent(new Event("credits-updated"))
  let failures = 0
  for (let attempt = 0; attempt < 360; attempt++) {
    await new Promise((resolve) =>
      setTimeout(resolve, attempt < 10 ? 2000 : 5000),
    )
    const status = await fetch(
      "/api/media-modes?id=" + encodeURIComponent(data.id),
      { cache: "no-store" },
    ).catch(() => null)
    if (!status?.ok) {
      if (++failures < 5) continue
      break
    }
    failures = 0
    const job: Job | undefined = (await status.json()).jobs.find(
      (j: Job) => j.id === data.id,
    )
    if (!job) break
    if (job.status === "released") {
      window.dispatchEvent(new Event("credits-updated"))
      throw new Error("Generation failed. Your credits were returned.")
    }
    if (job.status === "captured") {
      window.dispatchEvent(new Event("credits-updated"))
      for (const url of job.urls.filter(
        (u) => !job.outputs?.some((o) => o.url === u),
      )) {
        toast.success("Additional output available", {
          duration: 30000,
          action: {
            label: "Download",
            onClick: () => window.open(url, "_blank", "noopener,noreferrer"),
          },
        })
      }
      return job
    }
  }
  throw new Error("Still processing. Check History before submitting again.")
}

export function useStudioMode(
  id: string | undefined | null,
  text: string,
  refs: References = {},
) {
  const [state, setState] = useState<{
    owner: string
    choice: string
    settings: Inputs
  }>({ owner: "", choice: "", settings: {} })
  const base = studioModel(id)
  if (!base) return null
  const { choice, settings } =
    state.owner === id ? state : { choice: "", settings: {} as Inputs }
  const mode = resolveMode(base, choice, refs)
  const fields = mode.fields
  const options = family(base)
  const values: Inputs = defaults(mode)
  for (const f of fields) {
    const v = settings[f.key]
    if (v != null && (!f.choices || f.choices.includes(v as string)))
      values[f.key] = v
  }
  function update(key: string, value: unknown) {
    setState({
      owner: base!.id,
      choice,
      settings: { ...settings, [key]: value },
    })
  }
  function selectMode(value: string) {
    const shared = Object.fromEntries(
      Object.entries(settings).filter(([k]) =>
        [
          "resolution",
          "aspect_ratio",
          "duration",
          "output_format",
          "seed",
        ].includes(k),
      ),
    )
    setState({
      owner: base!.id,
      choice: value === "auto" ? "" : value,
      settings: shared,
    })
  }
  const prepare = (prompt = text, attachments = refs) => {
    const actual = resolveMode(base!, choice, attachments)
    const compatible = Object.fromEntries(
      Object.entries(values).filter(([k, v]) => {
        const f = actual.fields.find((field) => field.key === k)
        return f && (!f.choices || f.choices.includes(v as string))
      }),
    )
    return {
      actual,
      input: prepareMode(actual, compatible, prompt, attachments),
    }
  }
  let estimate: Inputs
  try {
    estimate = prepare().input
  } catch {
    estimate = values
  }
  const active = fields.filter(
    (f) => !["text", "prompt"].includes(f.key) && visible(f, values),
  )
  const ratios = active
    .find((f) => f.key === "aspect_ratio")
    ?.choices?.map(String)
  const maxImages = active.find((f) => f.key === "num_images")?.max
  const video = mode.kind === "video"
  const native: ParameterDefinition[] = []
  const nativeValues: ModelInputValues = {}
  // Translate the active endpoint into the parameter types the existing studio controls use.
  for (const key of video
    ? [
        "duration",
        "resolution",
        "aspect_ratio",
        "generate_audio",
        "audio",
        "task",
      ]
    : ["resolution", "image_size"]) {
    const field = active.find((f) => f.key === key)
    if (!field) continue
    const name = key === "audio" ? "generate_audio" : key
    const label = title(name)
    if (key === "duration") {
      const duration = Number(values[key])
      native.push({
        name,
        label,
        type: "number",
        ui_type: "select",
        enum: field.choices?.map(Number),
        min: field.min,
        max: field.max,
        default: duration,
      })
      nativeValues[name] = duration
    } else if (field.type === "boolean") {
      native.push({
        name,
        label,
        type: "boolean",
        ui_type: "switch",
        default: !!values[key],
      })
      nativeValues[name] = !!values[key]
    } else if (field.choices) {
      native.push({
        name,
        label,
        type: "string",
        ui_type: "select",
        enum: field.choices.map(String),
        default: String(values[key] ?? ""),
        affects_pricing: !video,
      })
      nativeValues[name] = String(values[key] ?? "")
    }
  }
  function onParametersChange(next: Inputs) {
    const patch: Inputs = {}
    for (const param of native) {
      if (
        !(param.name in next) ||
        next[param.name] === nativeValues[param.name]
      )
        continue
      const key =
        param.name === "generate_audio" && "audio" in values
          ? "audio"
          : param.name
      const field = fields.find((f) => f.key === key)
      patch[key] =
        field?.choices?.find((v) => String(v) === String(next[param.name])) ??
        next[param.name]
    }
    setState({ owner: base!.id, choice, settings: { ...settings, ...patch } })
  }
  function bindModel(model: Model): Model {
    const resolutions = active.find((f) => f.key === "resolution")?.choices
    return {
      ...model,
      aspect_ratios: ratios,
      max_images: maxImages,
      parameters: {
        parameters: [
          ...model.parameters.parameters.filter((p) =>
            [
              "image",
              "first_frame_image",
              "last_frame",
              "last_frame_image",
            ].includes(p.name),
          ),
          ...native,
        ],
      },
      pricing_config: !resolutions
        ? null
        : video
          ? {
              strategy: "per_second",
              defaultCreditsPerSecond: quote(mode, { ...values, duration: 1 }),
              tiers: resolutions.map((resolution) => ({
                match: { resolution: String(resolution) },
                creditsPerSecond: quote(mode, {
                  ...values,
                  resolution,
                  duration: 1,
                }),
              })),
            }
          : {
              strategy: "tiered_per_output",
              defaultCredits: quote(mode, { ...values, num_images: 1 }),
              dimensions: [
                {
                  parameter: "resolution",
                  values: Object.fromEntries(
                    resolutions.map((r) => [
                      String(r).toLowerCase(),
                      quote(mode, { ...values, resolution: r, num_images: 1 }),
                    ]),
                  ),
                },
              ],
            },
    }
  }
  const more = active.filter((f) => {
    if (
      mode.kind !== "audio" &&
      [
        "image_url",
        "start_image_url",
        "end_image_url",
        "image_urls",
        "reference_image_urls",
        "num_images",
        "aspect_ratio",
        "voice",
      ].includes(f.key)
    )
      return false
    if (video && (f.key === "video_url" || f.key === "audio")) return false
    return f.key !== "voice" && !native.some((p) => p.name === f.key)
  })
  const credits = quote(mode, estimate)
  const fileCount = more.filter(isFile).filter((f) => settings[f.key]).length
  const render = (f: Field) => {
    const k = f.key
    const value = values[k]
    const accept = k.includes("video")
      ? "video/*"
      : k.includes("audio")
        ? "audio/*"
        : k.includes("pdf")
          ? ".pdf"
          : k.includes("subtitle")
            ? ".srt,.vtt"
            : "image/*"
    return (
      <label key={mode.id + k} className="block min-w-0 text-xs font-medium">
        {title(k)}
        {f.required ? " *" : ""}
        {isFile(f) ? (
          value ? (
            <button
              type="button"
              onClick={() => update(k, undefined)}
              className={control}
            >
              {Array.isArray(value) ? value.length : 1} attached · Remove
            </button>
          ) : (
            <input
              className={control}
              type="file"
              accept={accept}
              multiple={f.type === "array"}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? [])
                if (files.length)
                  update(k, f.type === "array" ? files : files[0])
              }}
            />
          )
        ) : f.choices ? (
          <select
            className={control}
            value={String(value ?? "")}
            onChange={(e) =>
              update(
                k,
                f.choices?.find((c) => String(c) === e.target.value),
              )
            }
          >
            {f.initial == null && <option value="">Select</option>}
            {f.choices.map((c) => (
              <option key={c} value={c}>
                {String(c)}
              </option>
            ))}
          </select>
        ) : f.type === "boolean" ? (
          <input
            className="ml-2 align-middle accent-primary"
            type="checkbox"
            checked={!!value}
            onChange={(e) => update(k, e.target.checked)}
          />
        ) : f.type === "array" || f.type === "string" ? (
          <input
            className={control}
            placeholder={f.type === "array" ? "Separate with commas" : ""}
            value={String(value ?? "")}
            onChange={(e) =>
              update(
                k,
                f.type === "array"
                  ? e.target.value
                    ? e.target.value.split(",")
                    : undefined
                  : e.target.value,
              )
            }
          />
        ) : (
          <input
            type="number"
            className={control}
            min={f.min}
            max={f.max}
            step={f.type === "integer" ? 1 : "any"}
            value={String(value ?? "")}
            onChange={(e) =>
              update(
                k,
                e.target.value === "" ? undefined : e.target.valueAsNumber,
              )
            }
          />
        )}
        {f.help && (
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            {f.help}
          </span>
        )}
      </label>
    )
  }
  const voice = active.find((f) => f.key === "voice")
  const settingsControl = more.length ? (
    <Popover>
      <PopoverTrigger className={pill} aria-label={mode.name + " settings"}>
        {more.some(isFile) ? (
          <Paperclip size={14} />
        ) : (
          <SlidersHorizontal size={14} />
        )}
        {fileCount
          ? fileCount + " attached"
          : more.some((f) => isFile(f) && f.required && !estimate[f.key])
            ? "Add file"
            : "Settings"}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        collisionPadding={12}
        className="max-h-[65dvh] w-80 max-w-[90vw] space-y-3 overflow-y-auto"
      >
        <div className="text-sm font-semibold">
          {mode.name} · {title(mode.mode)}
        </div>
        {more.map(render)}
      </PopoverContent>
    </Popover>
  ) : null
  const modeSelect =
    options.length > (mode.kind === "image" ? 2 : 1) ? (
      <Select
        value={choice || (mode.kind === "audio" ? base.id : "auto")}
        onValueChange={selectMode}
      >
        <SelectTrigger
          aria-label="Generation mode"
          className={pill}
          hideChevron
        >
          {choice || mode.kind === "audio"
            ? (short[mode.mode] ?? title(mode.mode))
            : "Auto · " + (short[mode.mode] ?? title(mode.mode))}
          <ChevronDown size={12} />
        </SelectTrigger>
        <PromptControlMenuContent>
          <PromptControlMenuGroup label="Mode">
            {mode.kind !== "audio" && (
              <PromptControlMenuItem
                value="auto"
                label="Auto from attachments"
              />
            )}
            {options.map((m) => (
              <PromptControlMenuItem
                key={m.id}
                value={m.id}
                label={title(m.mode)}
              />
            ))}
          </PromptControlMenuGroup>
        </PromptControlMenuContent>
      </Select>
    ) : null
  const controls = (
    <div
      className={
        mode.kind === "audio"
          ? "flex flex-wrap items-center gap-1.5"
          : "flex shrink-0 items-center gap-1.5"
      }
    >
      {modeSelect}
      {settingsControl}
    </div>
  )
  return {
    mode,
    credits,
    controls,
    voice,
    values,
    update,
    bindModel,
    nativeValues,
    onParametersChange,
    ratios,
    ready:
      fields.every(
        (f) =>
          !f.required || (estimate[f.key] != null && estimate[f.key] !== ""),
      ) &&
      (mode.mode !== "reference-to-video" ||
        !!(
          estimate.image_urls ||
          estimate.video_urls ||
          estimate.reference_image_urls ||
          estimate.reference_video_urls ||
          (mode.name.startsWith("FLUX") && estimate.audio_urls)
        )) &&
      (!["editing", "extension"].includes(String(estimate.task)) ||
        !!estimate.video_urls),
    count: Number(estimate.num_images ?? 1),
    needsText: fields.some(
      (f) => ["prompt", "text"].includes(f.key) && f.required,
    ),
    async generate(prompt = text, attachments = refs, enhance = false) {
      const { actual, input } = prepare(prompt, attachments)
      return run(actual, input, enhance)
    },
  }
}
