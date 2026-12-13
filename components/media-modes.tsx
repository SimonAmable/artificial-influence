"use client"
import Image from "next/image"
import { useState, useEffect, useCallback } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog"
import { uploadFileToSupabase } from "@/lib/canvas/upload-helpers"
import {
  modes,
  defaults,
  quote,
  isFile,
  visible,
  type Field,
  type Inputs,
  type Mode,
} from "@/lib/media-modes"
import { Sparkles, X } from "lucide-react"

const control =
  "mt-1 block w-full rounded-xl border bg-background px-3 py-2 text-sm font-normal"
const label = (s: string) =>
  s
    .replace(/_urls?$/, "")
    .replace(/[-_]/g, " ")
    .replace(/^./, (c) => c.toUpperCase())
const primary = [
  "text",
  "prompt",
  "voice",
  "task",
  "resolution",
  "duration",
  "aspect_ratio",
  "image_size",
  "target_language",
  "result_type",
  "series_amount",
  "num_images",
]
type Job = {
  id: string
  mode: string
  date: string
  status: string
  credits: number
  urls: string[]
}

export function MediaModes({ kind }: { kind: "image" | "video" | "audio" }) {
  const available = modes.filter((m) => m.kind === kind)
  const names = [...new Set(available.map((m) => m.name))]
  const first = available.find((m) => m.mode.startsWith("text-to-"))!
  const [mode, setMode] = useState(first)
  const [input, setInput] = useState<Inputs>(() => defaults(first))
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [jobs, setJobs] = useState<Job[]>([])
  const [open, setOpen] = useState(false)
  const refresh = useCallback(async () => {
    const res = await fetch("/api/media-modes", { cache: "no-store" })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error)
    setJobs(data.jobs)
    return data.jobs.some((job: Job) => job.status === "reserved")
  }, [])
  useEffect(() => {
    if (!open) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const pending = await refresh()
        if (!stopped && pending) timer = setTimeout(poll, 5000)
      } catch {
        if (!stopped) setError("Could not load results. Reopen to retry.")
      }
    }
    void poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [open, refresh, busy])
  function select(next: Mode) {
    setMode(next)
    const values = defaults(next)
    for (const f of next.fields) {
      const previous = mode.fields.find((p) => p.key === f.key)
      if (
        previous &&
        input[f.key] != null &&
        (f.key === "prompt" ||
          f.key === "text" ||
          f.choices?.includes(input[f.key] as string))
      )
        values[f.key] = input[f.key]
    }
    setInput(values)
    setError("")
  }
  function update(key: string, value: unknown) {
    setInput((prev) => ({ ...prev, [key]: value }))
  }
  async function addReferences(files: File[]) {
    if (!files.length) return
    const images = files.filter((file) => file.type.startsWith("image/"))
    const videos = files.filter((file) => file.type.startsWith("video/"))
    const audio = files.filter((file) => file.type.startsWith("audio/"))
    const singleVideo = videos.length === 1 && files.length === 1
    const target = available.find((candidate) => {
      if (candidate.name !== mode.name) return false
      if (kind === "image")
        return singleVideo
          ? candidate.mode === "video-to-image"
          : images.length === files.length &&
              ["edit", "edit-image", "image-to-image"].includes(candidate.mode)
      if (images.length === 1 && files.length === 1)
        return candidate.mode === "image-to-video"
      if (singleVideo && mode.name.startsWith("HappyWan"))
        return candidate.mode === "edit-video"
      return candidate.mode === "reference-to-video"
    })
    if (
      !target ||
      images.length + videos.length + audio.length !== files.length
    ) {
      setError("Choose a compatible model or a different reference.")
      return
    }
    const groups: [Field, File[]][] = []
    for (const [type, items] of [
      ["image", images],
      ["video", videos],
      ["audio", audio],
    ] as const) {
      if (!items.length) continue
      const field = target.fields.find((f) =>
        [
          type + "_url",
          type + "_urls",
          "reference_" + type + "_urls",
          "start_" + type + "_url",
        ].includes(f.key),
      )
      if (!field || (field.type !== "array" && items.length > 1)) {
        setError("These references can't be combined in this mode.")
        return
      }
      groups.push([field, items])
    }
    select(target)
    for (const [field, items] of groups) {
      if (!(await upload(field, items))) break
    }
  }
  async function upload(field: Field, files: File[]) {
    setBusy("Uploading…")
    setError("")
    try {
      const urls = []
      if (!files.length) {
        update(field.key, undefined)
        return
      }
      if (files.length > (field.max ?? 14))
        throw new Error("Too many files for this mode.")
      for (const file of files) {
        const maxMB = Number(field.help?.match(/(\d+) MB/)?.[1] ?? 100)
        if (file.size > maxMB * 1024 * 1024)
          throw new Error("Choose a file under " + maxMB + " MB.")
        const result = await uploadFileToSupabase(file, "uploads", {
          maxSizeBytes: maxMB * 1024 * 1024,
        })
        if (!result)
          throw new Error("Upload failed. Please choose the file again.")
        urls.push(result.url)
      }
      update(field.key, field.type === "array" ? urls : urls[0])
      return true
    } catch (e) {
      update(field.key, undefined)
      setError((e as Error).message)
    } finally {
      setBusy("")
    }
  }
  async function submit() {
    setBusy("Submitting…")
    setError("")
    try {
      const res = await fetch("/api/media-modes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: mode.id, input }),
      })
      if (!res.ok) throw new Error((await res.json()).error)
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy("")
    }
  }
  function render(f: Field) {
    const k = f.key
    const val = String(input[k] ?? "")
    const large = [
      "text",
      "prompt",
      "instruction",
      "voice_instruction",
    ].includes(k)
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
      <label
        key={mode.id + k}
        className={
          "min-w-0 text-sm font-medium " +
          (large || isFile(f) ? "col-span-full" : "")
        }
      >
        {label(k)}
        {f.required ? " *" : ""}
        {isFile(f) && input[k] != null ? (
          <button
            type="button"
            className={control}
            onClick={() => update(k, undefined)}
          >
            {Array.isArray(input[k]) ? input[k].length : 1} attached · Remove
          </button>
        ) : isFile(f) ? (
          <input
            className={control}
            type="file"
            accept={accept}
            multiple={f.type === "array"}
            onChange={(e) => void upload(f, Array.from(e.target.files ?? []))}
          />
        ) : f.choices ? (
          <select
            className={control}
            value={val}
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
            className="ml-2"
            type="checkbox"
            checked={Boolean(input[k])}
            onChange={(e) => update(k, e.target.checked)}
          />
        ) : large ? (
          <textarea
            className={control}
            rows={4}
            placeholder={
              k === "text"
                ? "What should the voice say?"
                : "Describe what you want to create…"
            }
            value={val}
            onChange={(e) => update(k, e.target.value)}
          />
        ) : f.type === "array" ? (
          <input
            className={control}
            placeholder="Separate with commas"
            value={val}
            onChange={(e) =>
              update(k, e.target.value ? e.target.value.split(",") : undefined)
            }
          />
        ) : f.type === "string" ? (
          <input
            className={control}
            value={val}
            onChange={(e) => update(k, e.target.value)}
          />
        ) : (
          <input
            className={control}
            type="number"
            min={f.min}
            max={f.max}
            step={f.type === "integer" ? 1 : "any"}
            value={val}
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
  const fields = mode.fields.filter((f) => visible(f, input))
  const main = fields
    .filter((f) => primary.includes(f.key) || isFile(f) || f.required)
    .sort(
      (a, b) =>
        Number(!["prompt", "text"].includes(a.key)) -
        Number(!["prompt", "text"].includes(b.key)),
    )
  const extra = fields.filter((f) => !main.includes(f))
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="relative z-10 my-2 max-w-full shrink-0 self-center rounded-full"
        onClick={() => setOpen(true)}
      >
        <Sparkles />
        {kind === "image"
          ? "Nano Banana 3 · FLUX 3.1"
          : kind === "video"
            ? "HappyWan · FLUX 3.1"
            : "Seed Audio · Qwen"}{" "}
        & more
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] max-w-[96vw] gap-4 overflow-y-auto sm:max-w-4xl">
          <div className="flex items-center justify-between">
            <DialogTitle>New {kind} models</DialogTitle>
            <DialogClose aria-label="Close">
              <X />
            </DialogClose>
          </div>
          <DialogDescription>
            Choose a model and how you want to use it. Required fields are
            marked *.
          </DialogDescription>
          <div className="grid min-w-0 gap-6 md:grid-cols-[3fr_2fr]">
            <fieldset
              disabled={!!busy}
              className="grid min-w-0 grid-cols-2 gap-3"
            >
              <label className="text-sm">
                Model
                <select
                  className={control}
                  value={mode.name}
                  onChange={(e) => {
                    const group = available.filter(
                      (m) => m.name === e.target.value,
                    )
                    select(
                      group.find((m) => m.mode === mode.mode) ??
                        group.find(
                          (m) =>
                            ["edit", "edit-image", "image-to-image"].includes(
                              mode.mode,
                            ) &&
                            ["edit", "edit-image", "image-to-image"].includes(
                              m.mode,
                            ),
                        ) ??
                        group.find((m) => m.mode.startsWith("text-to-")) ??
                        group[0],
                    )
                  }}
                >
                  {names.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                Mode
                <select
                  className={control}
                  value={mode.id}
                  onChange={(e) =>
                    select(available.find((m) => m.id === e.target.value)!)
                  }
                >
                  {available
                    .filter((m) => m.name === mode.name)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {label(m.mode)}
                      </option>
                    ))}
                </select>
              </label>
              {kind !== "audio" && mode.mode.startsWith("text-to-") && (
                <label className="col-span-full cursor-pointer rounded-xl border border-dashed p-3 text-center text-sm hover:bg-muted focus-within:ring-2">
                  Add references and choose the mode automatically
                  <input
                    className="sr-only"
                    type="file"
                    multiple
                    accept={
                      kind === "video"
                        ? "image/*,video/*,audio/*"
                        : mode.name === "Nano Banana 3"
                          ? "image/*,video/*"
                          : "image/*"
                    }
                    onChange={(event) => {
                      void addReferences(Array.from(event.target.files ?? []))
                      event.target.value = ""
                    }}
                  />
                </label>
              )}
              {main.map(render)}
              {extra.length > 0 && (
                <details className="col-span-full">
                  <summary className="cursor-pointer text-sm">
                    More settings
                  </summary>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    {extra.map(render)}
                  </div>
                </details>
              )}
              {error && (
                <p
                  role="alert"
                  className="col-span-full text-sm text-destructive"
                >
                  {error}
                </p>
              )}
              <Button className="col-span-full" onClick={() => void submit()}>
                {busy || "Generate · " + quote(mode, input) + " credits"}
              </Button>
            </fieldset>
            <section className="min-w-0 rounded-2xl bg-muted/50 p-4 md:max-h-[60vh] md:overflow-y-auto">
              <h3 className="font-medium">Recent results</h3>
              <p className="text-xs text-muted-foreground">
                Save your files before the links expire.
              </p>
              {jobs.map((job) => {
                const model = modes.find((m) => m.id === job.mode)
                return (
                  <div key={job.id} className="mt-4 border-t pt-3 text-sm">
                    <strong>{model?.name}</strong> · {label(model?.mode ?? "")}
                    <p className="text-xs text-muted-foreground">
                      {new Date(job.date).toLocaleString()} · {job.credits}{" "}
                      credits
                    </p>
                    {job.status === "reserved"
                      ? "Generating…"
                      : job.status === "released"
                        ? "Failed · credits returned"
                        : job.urls.map((url, i) => (
                            <div key={url} className="mt-2">
                              {/\.(mp4|webm|mov)(\?|$)/i.test(url) ? (
                                <video
                                  className="w-full rounded-xl"
                                  controls
                                  src={url}
                                />
                              ) : /\.(mp3|wav|flac|m4a|ogg|aac)(\?|$)/i.test(
                                  url,
                                ) ? (
                                <audio className="w-full" controls src={url} />
                              ) : /\.(png|jpg|jpeg|webp)(\?|$)/i.test(url) ? (
                                <Image
                                  unoptimized
                                  width={640}
                                  height={640}
                                  className="h-auto w-full rounded-xl"
                                  src={url}
                                  alt={"Result " + (i + 1)}
                                />
                              ) : null}
                              <a
                                className="underline"
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Open file {i + 1}
                              </a>
                            </div>
                          ))}
                  </div>
                )
              })}
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
