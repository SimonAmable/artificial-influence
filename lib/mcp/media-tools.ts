import { createHash } from "node:crypto"
import { fileTypeFromBuffer } from "file-type"
import sharp from "sharp"
import { z } from "zod"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { prepareDirectUpload, storeUploadedFileFromServer } from "@/lib/uploads/server"
import { PRIVATE_UPLOAD_BUCKET } from "@/lib/uploads/shared"
import { resolveStoredObjectUrl } from "@/lib/uploads/resolve-stored-object-url"
import { buildAssetPageUrl } from "./urls"
import { downloadMcpMedia } from "./safe-download"
import type { McpAuthContext } from "./auth"
import type { ToolDefinition } from "./tools"

const id = z.string().uuid()
const tags = z.array(z.string().min(1).max(40)).max(12).optional()
const metadata = { title: z.string().trim().min(1).max(120), description: z.string().max(8000).optional(), tags }
const source = { uploadId: id.optional(), mediaId: z.string().min(1).optional() }
const schemas = {
  upload_media: z.object({ sourceUrl: z.string().url().optional(), base64: z.string().max(2_800_000).optional(), fileName: z.string().min(1).max(200).optional() }).refine(value => Boolean(value.sourceUrl) !== Boolean(value.base64), "Provide exactly one of sourceUrl or base64"),
  prepare_upload: z.object({ fileName: z.string().min(1).max(200), mimeType: z.string().regex(/^(image|video|audio)\/[a-zA-Z0-9.+-]+$/), sizeBytes: z.number().int().min(1).max(100 * 1024 * 1024), contentHash: z.string().regex(/^[a-f0-9]{64}$/) }),
  finalize_upload: z.object({ storagePath: z.string().min(1).max(500), fileName: z.string().min(1).max(200), contentHash: z.string().regex(/^[a-f0-9]{64}$/) }),
  create_asset: z.object({ ...metadata, ...source, category: z.enum(["character", "scene", "shorts", "element"]), idempotencyKey: z.string().min(8).max(128).optional() }).refine(value => Boolean(value.uploadId) !== Boolean(value.mediaId), "Provide exactly one uploadId or mediaId"),
  create_character: z.object({ ...metadata, ...source, idempotencyKey: z.string().min(8).max(128).optional() }).refine(value => Boolean(value.uploadId) !== Boolean(value.mediaId), "Provide exactly one uploadId or mediaId"),
  delete_asset: z.object({ assetId: id, confirmed: z.literal(true) }),
  inspect_media: z.object({ mediaId: z.string().min(1) }),
  analyze_media: z.object({ mediaIds: z.array(z.string().min(1)).min(1).max(8), focus: z.enum(["general", "style", "recreation", "prompt_pack"]).optional() }),
}
const descriptions: Record<keyof typeof schemas, string> = {
  upload_media: "Import an image, video or audio from a downloadable HTTPS URL or actual base64 bytes. Never invent bytes or use a local filesystem path. Inline uploads are limited to 2 MB; use prepare_upload for larger local files. Returns an uploadId for create_character/create_asset and a reusable mediaId.",
  prepare_upload: "Prepare a private upload for a local file up to 100 MB. Compute the file's SHA-256, then PUT the real file bytes to signedUrl with its Content-Type. Call finalize_upload afterward. If the host cannot transfer files, ask for an accessible file URL and use upload_media.",
  finalize_upload: "Verify uploaded file bytes and SHA-256, register the private upload and return reusable IDs. Only use the storagePath returned by prepare_upload.",
  create_asset: "Create a private reusable library asset from an uploadId or existing mediaId. Supply a title, category and helpful tags. Reuse idempotencyKey for retries.",
  create_character: "Save an uploaded or generated image as a named character that list_characters can find and generation tools can reuse. Supply its uploadId or mediaId and title. No retraining is required.",
  delete_asset: "Remove a saved asset or character from the library after the user requests deletion. Keeps the underlying media file because other work may reference it.",
  inspect_media: "Return an image preview as actual MCP image content so the assistant can inspect a saved character or generated image. For video/audio, returns a playable link; use a suitable analysis workflow rather than claiming to see it.",
  analyze_media: "Analyze saved images with structured vision: subject, style, composition, visible text and recreation guidance. Use inspect_media first when native image understanding is sufficient.",
}
export const MEDIA_TOOLS: ToolDefinition[] = (Object.keys(schemas) as Array<keyof typeof schemas>).map(name => ({ name, title: name.replaceAll("_", " "), description: descriptions[name], scopes: name === "inspect_media" ? ["assets:read", "generations:read"] : name === "analyze_media" ? ["assets:read", "assets:write", "generations:read", "generations:write"] : ["assets:write"], inputSchema: z.toJSONSchema(schemas[name]), outputSchema: { type: "object", additionalProperties: true }, annotations: { readOnlyHint: ["inspect_media", "analyze_media"].includes(name), destructiveHint: name === "delete_asset", idempotentHint: ["inspect_media", "prepare_upload", "finalize_upload", "upload_media", "delete_asset"].includes(name), openWorldHint: ["upload_media", "analyze_media"].includes(name) } }))

function admin() { const client = createServiceRoleClient(); if (!client) throw new Error("Media storage is unavailable"); return client }
async function storeBytes(bytes: Buffer, fileName: string | undefined, auth: McpAuthContext) {
  const type = await fileTypeFromBuffer(bytes)
  if (!type || !/^(image|video|audio)\//.test(type.mime) || ["image/svg+xml"].includes(type.mime)) throw new Error("Upload a supported image, video or audio file; the file signature was not recognized")
  const safeName = (fileName || "upload").replace(/[^\p{L}\p{N}._ -]/gu, "_").replace(/\.[^.]+$/, "").slice(0, 160) + `.${type.ext}`
  const upload = await storeUploadedFileFromServer({ bucket: PRIVATE_UPLOAD_BUCKET, source: "mcp", fileName: safeName, mimeType: type.mime, bytes: Uint8Array.from(bytes).buffer }, { supabase: admin(), userId: auth.user.id })
  return { ...upload, mediaId: `med_upload_${upload.uploadId}`, guidance: "Use create_character or create_asset to save this upload in the library. The URL expires; use get_media to refresh it." }
}

export async function callMediaTool(name: string, raw: Record<string, unknown>, auth: McpAuthContext): Promise<Record<string, unknown>> {
  const schema = schemas[name as keyof typeof schemas]
  if (!schema) throw new Error("Unknown media tool")
  const args = schema.parse(raw) as Record<string, unknown>
  const db = admin()
  if (name === "upload_media") {
    const encoded = typeof args.base64 === "string" ? args.base64.replace(/^data:[^;]+;base64,/, "") : null
    if (encoded && (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded) || encoded.length > 2_800_000)) throw new Error("Invalid or oversized base64; use prepare_upload for larger files")
    const bytes = encoded ? Buffer.from(encoded, "base64") : await downloadMcpMedia(String(args.sourceUrl))
    if (!bytes.length || (encoded && bytes.length > 2 * 1024 * 1024)) throw new Error("Inline uploads must contain between 1 byte and 2 MB")
    return storeBytes(bytes, args.fileName as string | undefined, auth)
  }
  if (name === "prepare_upload") {
    const input = args as { fileName: string; mimeType: string; sizeBytes: number; contentHash: string }
    const prepared = await prepareDirectUpload({ ...input, bucket: PRIVATE_UPLOAD_BUCKET, source: "mcp" }, { supabase: db, userId: auth.user.id })
    if (prepared.status === "existing") return { ...prepared.upload, mediaId: `med_upload_${prepared.upload.uploadId}`, status: "existing" }
    const { data, error } = await db.storage.from(PRIVATE_UPLOAD_BUCKET).createSignedUploadUrl(prepared.storagePath)
    if (error || !data) throw new Error("Could not prepare the upload")
    return { status: "upload_required", signedUrl: data.signedUrl, method: "PUT", headers: { "Content-Type": input.mimeType }, storagePath: prepared.storagePath, contentHash: input.contentHash, fileName: input.fileName, guidance: "PUT the real file bytes, then call finalize_upload. This upload URL expires in two hours." }
  }
  if (name === "finalize_upload") {
    const path = String(args.storagePath)
    if (!path.startsWith(`${auth.user.id}/user-uploads/${args.contentHash}.`) || !/^[a-zA-Z0-9/-]+\.[a-zA-Z0-9]+$/.test(path)) throw new Error("Use the exact storagePath returned by prepare_upload for this account")
    const url = await resolveStoredObjectUrl(db, PRIVATE_UPLOAD_BUCKET, path)
    const bytes = await downloadMcpMedia(url)
    if (createHash("sha256").update(bytes).digest("hex") !== args.contentHash) throw new Error("Uploaded bytes do not match the supplied SHA-256")
    return storeBytes(bytes, String(args.fileName), auth)
  }
  const { resolveMediaId } = await import("./tools")
  if (name === "inspect_media" || name === "analyze_media") {
    const ids = name === "inspect_media" ? [String(args.mediaId)] : args.mediaIds as string[]
    const media = await Promise.all(ids.map(value => resolveMediaId(auth.user.id, value)))
    if (name === "analyze_media") {
      if (media.some(item => item.type !== "image" || !item.url)) throw new Error("Analysis requires available image media IDs")
      const { analyzeMediaImages } = await import("@/lib/chat/analyze-media-core")
      const safeImages = await Promise.all(media.map(async item => {
        const bytes = await downloadMcpMedia(item.url!, 10 * 1024 * 1024)
        const upload = await storeBytes(bytes, item.title, auth)
        return { url: upload.url, filename: item.title }
      }))
      return analyzeMediaImages({ focus: (args.focus || "general") as "general" | "style" | "recreation" | "prompt_pack", images: safeImages })
    }
    const item = media[0]
    if (item.type !== "image" || !item.url) return { media: item }
    const bytes = await downloadMcpMedia(item.url, 20 * 1024 * 1024)
    const preview = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()
    return { media: item, preview: { type: "image", mimeType: "image/jpeg", data: preview.toString("base64") } }
  }
  if (name === "delete_asset") {
    const { data, error } = await db.from("assets").delete().eq("id", args.assetId).eq("user_id", auth.user.id).select("id")
    if (error) throw new Error("Could not delete this asset")
    return { deleted: Boolean(data?.length), assetId: args.assetId }
  }
  // Copy referenced media into owned private storage; never save someone else's storage path.
  let uploadId = args.uploadId as string | undefined
  if (!uploadId) {
    const media = await resolveMediaId(auth.user.id, String(args.mediaId))
    if (!media.url) throw new Error("This media is not ready")
    const upload = await storeBytes(await downloadMcpMedia(media.url), media.title, auth)
    uploadId = upload.uploadId
  }
  const { data: upload, error: uploadError } = await db.from("uploads").select("id,bucket,storage_path,mime_type").eq("id", uploadId).eq("user_id", auth.user.id).maybeSingle()
  if (uploadError || !upload) throw new Error("Upload not found in this account")
  const kind = String(upload.mime_type).split("/")[0]
  if (!["image", "video", "audio"].includes(kind)) throw new Error("Unsupported upload type")
  const category = name === "create_character" ? "character" : args.category
  if (category === "character" && kind !== "image") throw new Error("A character needs an image reference")
  const url = await resolveStoredObjectUrl(db, upload.bucket, upload.storage_path)
  const { data: asset, error } = await db.from("assets").insert({ user_id: auth.user.id, title: args.title, description: args.description || null, tags: args.tags || [], category, visibility: "private", asset_type: kind, upload_id: upload.id, supabase_storage_path: upload.storage_path, asset_url: url, thumbnail_url: kind === "image" ? url : null, metadata: { source: "mcp" } }).select("id,title,category").single()
  if (error || !asset) throw new Error("Could not save this asset")
  return { asset, mediaId: `med_asset_${asset.id}`, characterId: category === "character" ? asset.id : null, previewUrl: url, pageUrl: buildAssetPageUrl(asset.id, String(category)), guidance: category === "character" ? "The character is saved. Use this characterId with generate_image or generate_video." : "The asset is saved and can be found with search_media." }
}
