import "server-only"
import { createHash } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"
import { DEFAULT_UPLOAD_BUCKET } from "@/lib/uploads/shared"
import { family, studioModels } from "@/lib/studio-modes"

export type StudioOutput = { id: string; type: string; url: string }
export type StudioMetadata = {
  endpoint: string
  requestId?: string
  urls?: string[]
  outputs?: StudioOutput[]
  prompt?: string
  aspect?: string
  references?: string[]
  videos?: string[]
}
const formats: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  aac: "audio/aac",
  m4a: "audio/mp4",
  flac: "audio/flac",
  ogg: "audio/ogg",
  opus: "audio/ogg",
}
export async function storeStudioResults(
  db: SupabaseClient,
  job: {
    user_id: string
    idempotency_key: string
    metadata: StudioMetadata
    amount: number
  },
) {
  const { metadata, user_id: userId } = job
  const base = studioModels.find((b) =>
    family(b).some((m) => m.id === metadata.endpoint),
  )
  if (!base) throw new Error("Unknown generation model")
  const bucket = db.storage.from(DEFAULT_UPLOAD_BUCKET)
  const outputs: StudioOutput[] = []
  const urls: string[] = []
  for (const [index, source] of (metadata.urls ?? []).entries()) {
    const url = new URL(source)
    if (
      url.protocol !== "https:" ||
      !/(^|\.)fal\.(media|ai|run)$/.test(url.hostname)
    )
      throw new Error("Unexpected output host")
    const suffix = url.pathname.split(".").pop()?.toLowerCase() ?? ""
    // Non-preview exports are companion downloads, never executable page content.
    if (["svg", "srt", "vtt", "json", "txt", "zip", "pcm"].includes(suffix)) {
      urls.push(source)
      continue
    }
    const bytes = createHash("sha256")
      .update(job.idempotency_key + ":" + index)
      .digest("hex")
    const id = [
      bytes.slice(0, 8),
      bytes.slice(8, 12),
      "4" + bytes.slice(13, 16),
      "8" + bytes.slice(17, 20),
      bytes.slice(20, 32),
    ].join("-")
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(60000),
    })
    if (!response.ok || !response.body)
      throw new Error("Could not retrieve output")
    const mime = response.headers.get("content-type")?.split(";")[0]
    const ext = Object.hasOwn(formats, suffix)
      ? suffix
      : Object.keys(formats).find((k) => formats[k] === mime)
    if (!ext) {
      urls.push(source)
      continue
    }
    const type = formats[ext].split("/")[0]
    const path = userId + "/" + type + "-generations/" + id + "." + ext
    const uploaded = await bucket.upload(path, response.body, {
      contentType: formats[ext],
      upsert: false,
      duplex: "half",
    })
    if (
      uploaded.error &&
      !/duplicate|already exists/i.test(uploaded.error.message)
    )
      throw uploaded.error
    const saved = await db.from("generations").upsert(
      {
        id,
        user_id: userId,
        prompt: metadata.prompt || null,
        type,
        tool: type,
        model: base.id,
        status: "completed",
        supabase_storage_path: path,
        is_public: false,
        finished_at: new Date().toISOString(),
        aspect_ratio: metadata.aspect || null,
        quoted_credits: outputs.length ? 0 : job.amount,
        reference_images_supabase_storage_path: metadata.references ?? null,
        reference_videos_supabase_storage_path: metadata.videos ?? null,
        metadata: { endpoint: metadata.endpoint, modelName: base.name },
      },
      { onConflict: "id", ignoreDuplicates: true },
    )
    if (saved.error) throw saved.error
    const stored = bucket.getPublicUrl(path).data.publicUrl
    outputs.push({ id, type, url: stored })
    urls.push(stored)
  }
  return { outputs, urls }
}
