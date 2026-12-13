"use client"
import { useState } from "react"
import { ChevronDown, SlidersHorizontal, Paperclip } from "lucide-react"
import { toast } from "sonner"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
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
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-background/60 px-3 text-xs font-medium hover:bg-accent"
const control =
  "mt-1 block w-full rounded-xl border border-border bg-background p-2 text-sm text-foreground"
const primary = [
  "resolution",
  "image_size",
  "aspect_ratio",
  "duration",
  "num_images",
  "task",
  "series_amount",
]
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
async function run(mode: Mode, values: Inputs) {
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
    body: JSON.stringify({ mode: mode.id, input }),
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
  const hiddenFile = (f: Field) =>
    mode.kind !== "audio" &&
    ["image_url", "start_image_url", "end_image_url"].includes(f.key)
  const quick = active
    .map((f) =>
      ["num_images", "duration", "series_amount"].includes(f.key) &&
      f.type === "integer" &&
      f.min != null &&
      f.max != null
        ? {
            ...f,
            choices: Array.from(
              { length: f.max - f.min + 1 },
              (_, i) => i + f.min!,
            ),
          }
        : f,
    )
    .filter((f) => primary.includes(f.key) && f.choices)
  const more = active.filter(
    (f) =>
      !quick.some((q) => q.key === f.key) &&
      !hiddenFile(f) &&
      f.key !== "voice",
  )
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
    options.length > 1 ? (
      <Select
        value={choice || (mode.kind === "audio" ? base.id : "auto")}
        onValueChange={selectMode}
      >
        <SelectTrigger
          aria-label="Generation mode"
          className={pill}
          hideChevron
        >
          {choice
            ? (short[mode.mode] ?? title(mode.mode))
            : mode.kind === "audio"
              ? title(mode.mode)
              : "Auto · " + (short[mode.mode] ?? title(mode.mode))}
          <ChevronDown size={12} />
        </SelectTrigger>
        <SelectContent>
          {mode.kind !== "audio" && (
            <SelectItem value="auto">Auto from attachments</SelectItem>
          )}
          {options.map((m) => (
            <SelectItem key={m.id} value={m.id}>
              {title(m.mode)}
            </SelectItem>
          ))}
        </SelectContent>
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
      {quick.map((f) => (
        <Select
          key={f.key}
          value={String(values[f.key] ?? "")}
          onValueChange={(v) =>
            update(
              f.key,
              f.choices?.find((c) => String(c) === v),
            )
          }
        >
          <SelectTrigger className={pill} aria-label={title(f.key)} hideChevron>
            <SelectValue placeholder={title(f.key)} />
          </SelectTrigger>
          <SelectContent>
            {f.choices!.map((c) => (
              <SelectItem key={c} value={String(c)}>
                {String(c)}
                {f.key === "duration"
                  ? "s"
                  : f.key === "num_images" || f.key === "series_amount"
                    ? "×"
                    : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      {settingsControl}
    </div>
  )
  return {
    mode,
    credits,
    controls,
    voice: voice ? render(voice) : null,
    settingsControl,
    count: Number(estimate.num_images ?? 1),
    needsText: fields.some(
      (f) => ["prompt", "text"].includes(f.key) && f.required,
    ),
    async generate(prompt = text, attachments = refs) {
      const { actual, input } = prepare(prompt, attachments)
      return run(actual, input)
    },
  }
}
