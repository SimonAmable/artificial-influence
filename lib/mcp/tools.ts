import "server-only"
import { MEDIA_TOOLS, callMediaTool } from "./media-tools"
import { getOperation } from "./operations"
import { resolveStoredObjectUrl } from "@/lib/uploads/resolve-stored-object-url"
import { WORKSPACE_TOOLS, callWorkspaceTool } from "./workspace-tools"
import { modelOptionsSchema } from "./model-schema"
import { validateSchema } from "./protocol/validation"
import { DEFAULT_IMAGE_MODEL_IDENTIFIER } from "@/lib/constants/models"
import { parseAgentUsageGuide } from "@/lib/types/agent-usage"

import { filterPublicCatalogModels } from "@/lib/server/model-catalog-visibility"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { McpAuthError, type McpAuthContext } from "@/lib/mcp/auth"
import {
  buildAssetPageUrl,
  buildGenerationPageUrl,
} from "@/lib/mcp/urls"
import { UNICAN_MEDIA_WIDGET_URI } from "@/lib/mcp/widget"
import { resolveAssetAccessUrl, type AssetAccessRow } from "@/lib/assets/resolve-asset-access-url"

type JsonObject = Record<string, unknown>
type ToolMeta = {
  ui?: {
    resourceUri?: string
    visibility?: Array<"model" | "app">
  }
  [key: string]: unknown
}

export type ToolDefinition = {
  name: string
  title: string
  description: string
  inputSchema: JsonObject
  outputSchema: JsonObject
  scopes: string[]
  annotations?: JsonObject
  _meta?: ToolMeta
}

const BEARER_SECURITY_SCHEMES = [{ type: "http", scheme: "bearer" }]
const GENERATION_TOOL_META = {
  ui: {
    resourceUri: UNICAN_MEDIA_WIDGET_URI,
    visibility: ["model", "app"],
  },
} satisfies ToolMeta

type MediaKind = "image" | "video" | "audio"
type MediaReferenceRole = "reference_image" | "first_frame" | "last_frame" | "reference_video" | "reference_audio"
export type ResolvedMedia = {
  mediaId: string
  source: "asset" | "generation" | "upload"
  sourceId: string
  type: MediaKind
  status: string
  title: string
  url: string | null
}

export const MCP_TOOLS: ToolDefinition[] = [
  {
    name: "get_account",
    title: "Get account",
    description: "Return the connected Unican account id and email.",
    scopes: ["account:read"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: accountOutputSchema(),
    annotations: readOnlyAnnotations(),
  },
  {
    name: "list_models",
    title: "List models",
    description: "List every active Unican generation model at once. This tool accepts no input; group or choose models from the returned model metadata.",
    scopes: ["models:read"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    outputSchema: modelsOutputSchema(),
    annotations: readOnlyAnnotations(),
  },
  {
    name: "list_generations",
    title: "List generations",
    description: "List recent generation history for the connected user.",
    scopes: ["generations:read"],
    inputSchema: generationListSchema(),
    outputSchema: generationListOutputSchema(),
    annotations: readOnlyAnnotations(),
  },
  {
    name: "search_media",
    title: "Search media",
    description:
      "Search library assets and completed generations by keyword. For saved character faces, prefer list_characters (paginated roster). Returns mediaId, previewUrl, and pageUrl.",
    scopes: ["assets:read", "generations:read"],
    inputSchema: mediaSearchSchema(),
    outputSchema: mediaSearchOutputSchema(),
    annotations: readOnlyAnnotations(),
  },
  {
    name: "list_characters",
    title: "List characters",
    description:
      "Find saved character faces by name, description or tag. Follow pagination.nextOffset to see more. Use get_character to resolve a name, then pass characterId or referenceMedia to generation tools.",
    scopes: ["assets:read"],
    inputSchema: characterListSchema(),
    outputSchema: characterListOutputSchema(),
    annotations: readOnlyAnnotations(),
  },
  {
    name: "search_generations",
    title: "Search generations",
    description: "Search generation history by prompt, model, type, status, or tool.",
    scopes: ["generations:read"],
    inputSchema: generationListSchema({ includeSearch: true }),
    outputSchema: generationListOutputSchema(),
    annotations: readOnlyAnnotations(),
  },
  {
    name: "get_generation",
    title: "Get generation",
    description:
      "Refresh the status and output of an existing UniCan generation by generationId. Use when a prior generate_* call returned pending or you need the latest media URL.",
    scopes: ["generations:read"],
    inputSchema: {
      type: "object",
      properties: {
        generationId: { type: "string", description: "Generation UUID." },
      },
      required: ["generationId"],
      additionalProperties: false,
    },
    outputSchema: generationOutputSchema(),
    annotations: readOnlyAnnotations(),
    _meta: { ui: { visibility: ["model", "app"] } },
  },
  {
    name: "generate_image",
    title: "Generate image",
    description:
      "Create an image using an active UniCan image model (for example google/nano-banana-2-lite). For a consistent face, call list_characters first (no args lists every saved character), then pass referenceMedia with the chosen mediaId. If the result is still pending after this call, use get_generation with the returned generationId.",
    scopes: ["generations:write"],
    inputSchema: generateImageSchema(),
    outputSchema: generatedMediaOutputSchema(),
    annotations: billableGenerationAnnotations(),
    _meta: GENERATION_TOOL_META,
  },
  {
    name: "generate_video",
    title: "Generate video",
    description: "Create a video using an active Unican video model.",
    scopes: ["generations:write"],
    inputSchema: generateVideoSchema(),
    outputSchema: generatedMediaOutputSchema(),
    annotations: billableGenerationAnnotations(),
    _meta: GENERATION_TOOL_META,
  },
  {
    name: "generate_audio",
    title: "Generate audio",
    description: "Create text-to-speech audio using an active Unican audio provider.",
    scopes: ["generations:write"],
    inputSchema: generateAudioSchema(),
    outputSchema: generatedMediaOutputSchema(),
    annotations: billableGenerationAnnotations(),
    _meta: GENERATION_TOOL_META,
  },
]

export function serializeToolDefinition(tool: ToolDefinition) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    annotations: tool.annotations,
    securitySchemes: BEARER_SECURITY_SCHEMES,
    _meta: {
      securitySchemes: BEARER_SECURITY_SCHEMES,
      ...tool._meta,
    },
  }
}

export function getToolDefinition(name: string) {
  return MCP_TOOLS.find((tool) => tool.name === name) || null
}

export async function callMcpTool(options: {
  auth: McpAuthContext
  args: JsonObject
  name: string
  origin: string
}) {
  assertMcpReferenceScopes(options)
  if (MEDIA_TOOLS.some(tool => tool.name === options.name)) return callMediaTool(options.name, options.args, options.auth)
  if (options.name === "get_operation") return getOperation(options.auth, String(options.args.operationId))
  if (WORKSPACE_TOOLS.some(tool => tool.name === options.name)) return callWorkspaceTool(options.name, options.args, options.auth)
  switch (options.name) {
    case "get_character": return getCharacter(options.auth.user.id, options.args)
    case "get_media": return resolveMediaId(options.auth.user.id, String(options.args.mediaId))
    case "search_models": return searchModels(options.args)
    case "get_model_schema": return getModelSchema(String(options.args.model))
    case "preflight_generation": return preflightGeneration(options.auth.user.id, options.args)
    case "get_account":
      return getAccount(options.auth)
    case "list_models":
      return listModels(options.args)
    case "list_generations":
      return listGenerations(options.auth.user.id, options.args)
    case "search_media":
      return searchMedia(options.auth.user.id, options.args)
    case "list_characters":
      return listCharacters(options.auth.user.id, options.args)
    case "search_generations":
      return listGenerations(options.auth.user.id, options.args)
    case "get_generation":
      return getGeneration(options.auth.user.id, String(options.args.generationId || ""))
    case "generate_image":
      return generateImage({ ...options, args: await prepareGenerationArgs(options.auth.user.id, "image", options.args) })
    case "generate_video":
      return generateVideo({ ...options, args: await prepareGenerationArgs(options.auth.user.id, "video", options.args) })
    case "generate_audio":
      return generateAudio(options)
    default:
      throw new Error(`Unknown MCP tool: ${options.name}`)
  }
}

async function getAccount(auth: McpAuthContext) {
  const supabase = requireServiceRole()
  const { data: profile } = await supabase
    .from("profiles")
    .select("credits, is_pro")
    .eq("id", auth.user.id)
    .maybeSingle()

  return {
    account: {
      id: auth.user.id,
      email: auth.user.email || null,
      credits: typeof profile?.credits === "number" ? profile.credits : null,
      isPro: Boolean(profile?.is_pro),
    },
  }
}

export async function auditMcpToolCall(input: {
  auth: McpAuthContext
  toolName: string
  status: "success" | "error"
  request: JsonObject
  response: JsonObject
  errorMessage?: string | null
  generationId?: string | null
  durationMs?: number
}) {
  const supabase = createServiceRoleClient()
  if (!supabase) return

  const { error } = await supabase.from("mcp_tool_calls").insert({
    user_id: input.auth.user.id,
    client_id: input.auth.clientId,
    token_id: input.auth.tokenId,
    tool_name: input.toolName,
    duration_ms: input.durationMs ?? null,
    status: input.status,
    error_message: input.errorMessage || null,
    generation_id: input.generationId || null,
    request: input.request,
    response: input.response,
  })
  if (error) console.error("[mcp-audit] Could not record tool call", error.code)
}

async function listModels(args: JsonObject) {
  const supabase = requireServiceRole()
  void args

  const query = supabase
    .from("models")
    .select("*")
    .eq("is_active", true)
    .order("name", { ascending: true })

  const { data, error } = await query
  if (error) throw new Error(error.message)

  const models = filterPublicCatalogModels(data || []).map((model) => {
    const aspectRatios = stringArray(model.aspect_ratios)
    const type = typeof model.type === "string" ? model.type : "model"
    const provider = typeof model.provider === "string" ? model.provider : null
    return {
      id: model.id,
      identifier: model.identifier,
      label: model.name,
      name: model.name,
      description: model.description,
      kind: type,
      type,
      provider,
      badges: [
        type,
        provider,
        aspectRatios.length > 0 ? aspectRatios.join(", ") : null,
        model.max_images && Number(model.max_images) > 1 ? `up to ${model.max_images}` : null,
      ].filter(Boolean),
      modelCost: model.model_cost,
      modelCostPerSecond: model.model_cost_per_second ?? null,
      supportsReferenceImage: Boolean(model.supports_reference_image),
      supportsReferenceVideo: Boolean(model.supports_reference_video),
      supportsReferenceAudio: Boolean(model.supports_reference_audio),
      supportsFirstFrame: Boolean(model.supports_first_frame),
      supportsLastFrame: Boolean(model.supports_last_frame),
      aspectRatios,
      defaultAspectRatio: typeof model.default_aspect_ratio === "string" ? model.default_aspect_ratio : null,
      durationOptions: model.duration_options ?? null,
      maxImages: model.max_images ?? null,
      parameters: model.parameters ?? null,
      usageGuide: parseAgentUsageGuide(model.agent_usage),
      defaultSettings: {
        aspectRatio: typeof model.default_aspect_ratio === "string" ? model.default_aspect_ratio : null,
      },
    }
  })

  return {
    models,
    total: models.length,
    groups: groupCounts(models.map((model) => model.type)),
  }
}

async function listGenerations(userId: string, args: JsonObject) {
  const supabase = requireServiceRole()
  const limit = clampInt(args.limit, 1, 50, 20)
  const offset = clampInt(args.offset, 0, 10000, 0)
  const search = typeof args.search === "string" ? args.search.trim().slice(0, 120) : ""

  let query = supabase
    .from("generations")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1)

  if (isMediaType(args.type)) query = query.eq("type", args.type)
  if (typeof args.model === "string" && args.model.trim()) query = query.eq("model", args.model.trim())
  if (typeof args.status === "string" && args.status.trim()) query = query.eq("status", args.status.trim())
  if (typeof args.tool === "string" && args.tool.trim()) query = query.eq("tool", args.tool.trim())

  if (search) {
    const escaped = search.replace(/[\\%_]/g, (match) => `\\${match}`).replace(/[,()]/g, " ")
    const pattern = `%${escaped}%`
    query = query.or([
      `prompt.ilike.${pattern}`,
      `model.ilike.${pattern}`,
      `tool.ilike.${pattern}`,
      `type.ilike.${pattern}`,
    ].join(","))
  }

  const { data, error } = await query
  if (error) throw new Error(error.message)
  const generations = (data || []).map((row) => mapGeneration(row))
  const items = generations.map(generationToMediaItem)

  return {
    generations,
    items,
    pagination: {
      limit,
      offset,
      returned: data?.length ?? 0,
      hasMore: (data?.length ?? 0) === limit,
    },
  }
}

async function searchMedia(userId: string, args: JsonObject) {
  const supabase = requireServiceRole()
  const limit = clampInt(args.limit, 1, 40, 12)
  const search = typeof args.search === "string" ? args.search.trim().slice(0, 120) : ""
  const requestedType = isMediaType(args.type) ? args.type : null
  const source = args.source === "asset" || args.source === "generation" ? args.source : null
  const category =
    typeof args.category === "string" && args.category.trim() ? args.category.trim() : null
  const offset = clampInt(args.offset, 0, 1000000, 0)
  let hasMore = false
  const media: JsonObject[] = []

  if (source !== "generation") {
    const { data, error } = await supabase.rpc("mcp_search_assets", { p_user_id: userId, p_search: search, p_category: category, p_type: requestedType, p_limit: limit + 1, p_offset: offset })
    if (error) throw new Error(error.message)
    hasMore ||= (data?.length || 0) > limit
    for (const row of (data || []).slice(0, limit)) {
      const id = String(row.id)
      const type = isMediaType(row.asset_type) ? row.asset_type : "image"
      const rowCategory = typeof row.category === "string" ? row.category : null
      const previewUrl = await resolveAssetAccessUrl(supabase, row as AssetAccessRow).catch(() => null)
      media.push({
        mediaId: mediaIdFor("asset", id),
        source: "asset",
        type,
        status: "ready",
        title: typeof row.title === "string" ? row.title : "Untitled asset",
        description: typeof row.description === "string" ? row.description : null,
        category: rowCategory,
        tags: Array.isArray(row.tags) ? row.tags : [],
        previewUrl,
        pageUrl: buildAssetPageUrl(id, rowCategory),
        createdAt: typeof row.created_at === "string" ? row.created_at : null,
      })
    }
  }

  if (source !== "asset") {
    let query = supabase
      .from("generations")
      .select("id, type, status, prompt, model, created_at, supabase_storage_path")
      .eq("user_id", userId)
      .eq("status", "completed")
      .order("created_at", { ascending: false })
      .range(offset, offset + limit)

    if (requestedType) query = query.eq("type", requestedType)
    if (search) {
      const pattern = `%${escapeLike(search)}%`
      query = query.or(`prompt.ilike.${pattern},model.ilike.${pattern}`)
    }

    const { data, error } = await query
    if (error) throw new Error(error.message)
    hasMore ||= (data?.length || 0) > limit
    for (const row of (data || []).slice(0, limit)) {
      const id = String(row.id)
      const type = isMediaType(row.type) ? row.type : "image"
      const prompt = typeof row.prompt === "string" ? row.prompt : null
      const storagePath = typeof row.supabase_storage_path === "string" ? row.supabase_storage_path : null
      const previewUrl = storagePath
        ? supabase.storage.from("public-bucket").getPublicUrl(storagePath).data.publicUrl
        : null
      media.push({
        mediaId: mediaIdFor("generation", id),
        source: "generation",
        type,
        status: typeof row.status === "string" ? row.status : "completed",
        title: prompt || (typeof row.model === "string" ? row.model : "Generated media"),
        description: prompt,
        category: null,
        tags: [],
        previewUrl,
        pageUrl: buildGenerationPageUrl(id),
        createdAt: typeof row.created_at === "string" ? row.created_at : null,
      })
    }
  }

  return { media, pagination: { limitPerSource: limit, offset, hasMore, nextOffset: hasMore ? offset + limit : null }, guidance: "With no source filter, this returns one page from each source. Pass nextOffset to continue, or choose asset/generation to search one source." }
}

async function listCharacters(userId: string, args: JsonObject) {
  const supabase = requireServiceRole()
  const limit = clampInt(args.limit, 1, 50, 50)
  const search = typeof args.search === "string" ? args.search.trim().slice(0, 120) : ""

  const offset = clampInt(args.offset, 0, 1000000, 0)
  const { data, error } = await supabase.rpc("mcp_search_assets", { p_user_id: userId, p_search: search, p_category: "character", p_type: "image", p_limit: limit + 1, p_offset: offset })

  if (error) throw new Error(error.message)

  const characters: JsonObject[] = []
  for (const row of (data || []).slice(0, limit)) {
    const id = String(row.id)
    const rowCategory = typeof row.category === "string" ? row.category : "character"
    const previewUrl = await resolveAssetAccessUrl(supabase, row as AssetAccessRow).catch(() => null)
    characters.push({
      mediaId: mediaIdFor("asset", id),
      source: "asset",
      type: "image",
      status: "ready",
      title: typeof row.title === "string" ? row.title : "Untitled character",
      description: typeof row.description === "string" ? row.description : null,
      category: rowCategory,
      tags: Array.isArray(row.tags) ? row.tags : [],
      previewUrl,
      pageUrl: buildAssetPageUrl(id, rowCategory),
      createdAt: typeof row.created_at === "string" ? row.created_at : null,
    })
  }

  return {
    characters,
    total: characters.length,
    media: characters,
    pagination: { limit, offset, hasMore: (data?.length || 0) > limit, nextOffset: (data?.length || 0) > limit ? offset + limit : null },
    guidance: characters.length ? "Use a returned mediaId or characterId when generating." : "No saved characters matched in this account. Retry without search, check get_account, or search_media for images saved under another category.",
  }
}

async function getGeneration(userId: string, generationId: string) {
  if (!generationId) throw new Error("generationId is required")
  const supabase = requireServiceRole()
  const { data, error } = await supabase
    .from("generations")
    .select("*")
    .eq("id", generationId)
    .eq("user_id", userId)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data) throw new Error("Generation not found")
  if (["pending", "queued", "processing", "starting", "in_progress"].includes(data.status) && data.replicate_prediction_id && data.fal_endpoint_id) {
    if (data.type === "image" && String(data.fal_endpoint_id).startsWith("wavespeed:")) { const { completeWaveSpeedPendingImageAdmin } = await import("@/lib/server/wavespeed-image-completion"); await completeWaveSpeedPendingImageAdmin(data.replicate_prediction_id) }
    else if (data.type === "image") { const { completeFalPendingImageAdmin } = await import("@/lib/server/fal-image-completion"); await completeFalPendingImageAdmin(data.replicate_prediction_id) }
    if (data.type === "video" && String(data.fal_endpoint_id).startsWith("wavespeed:")) { const { completeWaveSpeedPendingVideoAdmin } = await import("@/lib/server/wavespeed-video"); await completeWaveSpeedPendingVideoAdmin(data.replicate_prediction_id) }
    else if (data.type === "video") { const { completeFalPendingVideoAdmin } = await import("@/lib/server/fal-video-completion"); await completeFalPendingVideoAdmin(data.replicate_prediction_id) }
    const refreshed = await supabase.from("generations").select("*").eq("id", generationId).eq("user_id", userId).single()
    if (refreshed.error) throw new Error("Could not refresh generation status")
    Object.assign(data, refreshed.data)
  }
  const generation = mapGeneration(data)
  return {
    generation,
    items: [generationToMediaItem(generation)],
    prompt: stringOrNull(generation.prompt),
    model: stringOrNull(generation.model),
    status: stringOrNull(generation.status),
  }
}

async function generateImage(options: {
  auth: McpAuthContext
  args: JsonObject
  origin: string
}) {
  const form = new FormData()
  appendString(form, "prompt", options.args.prompt)
  appendString(form, "model", options.args.model)
  form.set("tool", "mcp")

  const referenceUrls = collectStringArray(options.args.referenceImageUrls)
  const references = await resolveMediaReferences(options.auth.user.id, options.args.referenceMedia)
  for (const reference of references) {
    if (reference.role !== "reference_image") {
      throw new Error("Image generation only accepts reference_image media references")
    }
    if (reference.media.type !== "image") {
      throw new Error("Image generation references must be images")
    }
    if (!reference.media.url) throw new Error(`Media ${reference.media.mediaId} is not ready to use`)
    referenceUrls.push(reference.media.url)
  }
  if (typeof options.args.sourceGenerationId === "string") {
    const source = await resolveGenerationUrl(options.auth.user.id, options.args.sourceGenerationId)
    if (source?.url) referenceUrls.push(source.url)
  }

  for (const url of [...new Set(referenceUrls)]) {
    form.append("referenceImageUrls", url)
  }

  appendOptionsToForm(form, options.args.options)

  const response = await fetch(`${options.origin}/api/generate-image`, {
    method: "POST",
    headers: { authorization: `Bearer ${options.auth.rawToken}` },
    body: form,
  })

  const result = await normalizeGenerationResponse(await safeJson(response), response.status, {
    type: "image",
    model: stringOrNull(options.args.model),
    prompt: stringOrNull(options.args.prompt),
  })

  return finalizeAsyncGenerationResult(options.auth.user.id, result as JsonObject)
}

async function generateVideo(options: {
  auth: McpAuthContext
  args: JsonObject
  origin: string
}) {
  const body: JsonObject = {
    ...(isPlainObject(options.args.options) ? options.args.options : {}),
    tool: "mcp",
  }
  copyString(options.args, body, "prompt")
  copyString(options.args, body, "model")
  copyString(options.args, body, "image")
  copyString(options.args, body, "first_frame_image")
  copyString(options.args, body, "last_frame_image")
  copyString(options.args, body, "video")
  copyString(options.args, body, "reference_video")

  const references = await resolveMediaReferences(options.auth.user.id, options.args.referenceMedia)
  for (const reference of references) {
    if (!reference.media.url) throw new Error(`Media ${reference.media.mediaId} is not ready to use`)
    switch (reference.role) {
      case "reference_image":
        if (reference.media.type !== "image") throw new Error("reference_image must use an image")
        assignReferenceUrl(body, "image", reference.media.url)
        break
      case "first_frame":
        if (reference.media.type !== "image") throw new Error("first_frame must use an image")
        assignReferenceUrl(body, "first_frame_image", reference.media.url)
        break
      case "last_frame":
        if (reference.media.type !== "image") throw new Error("last_frame must use an image")
        assignReferenceUrl(body, "last_frame_image", reference.media.url)
        break
      case "reference_audio":
        if (reference.media.type !== "audio") throw new Error("reference_audio must use audio")
        body.reference_audios = [reference.media.url]
        break
      case "reference_video":
        if (reference.media.type !== "video") throw new Error("reference_video must use a video")
        assignReferenceUrl(body, "reference_video", reference.media.url)
        break
      default:
        throw new Error(`${reference.role} is not supported for video generation`)
    }
  }

  if (typeof options.args.sourceGenerationId === "string" && !body.image && !body.first_frame_image) {
    const source = await resolveGenerationUrl(options.auth.user.id, options.args.sourceGenerationId)
    if (source?.url) {
      body.image = source.url
      body.first_frame_image = source.url
    }
  }

  const response = await fetch(`${options.origin}/api/generate-video-any-model`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${options.auth.rawToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  })

  const result = await normalizeGenerationResponse(await safeJson(response), response.status, {
    type: "video",
    model: stringOrNull(options.args.model),
    prompt: stringOrNull(options.args.prompt),
  })

  return finalizeAsyncGenerationResult(options.auth.user.id, result as JsonObject)
}

async function generateAudio(options: {
  auth: McpAuthContext
  args: JsonObject
  origin: string
}) {
  if (Array.isArray(options.args.referenceMedia) && options.args.referenceMedia.length > 0) {
    throw new Error("Audio generation does not support media references yet")
  }
  const body: JsonObject = {
    ...(isPlainObject(options.args.options) ? options.args.options : {}),
  }
  copyString(options.args, body, "text")
  copyString(options.args, body, "provider")
  copyString(options.args, body, "model")
  copyString(options.args, body, "voice")
  copyString(options.args, body, "stylePrompt")
  copyString(options.args, body, "languageCode")

  const response = await fetch(`${options.origin}/api/generate-audio`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${options.auth.rawToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  })

  const result = await normalizeGenerationResponse(await safeJson(response), response.status, {
    type: "audio",
    model: stringOrNull(options.args.model),
    prompt: stringOrNull(options.args.text),
  })

  return finalizeAsyncGenerationResult(options.auth.user.id, result as JsonObject)
}

async function finalizeAsyncGenerationResult(userId: string, result: JsonObject) {
  const status = stringOrNull(result.status)
  const generationId = stringOrNull(result.generationId)
  if (!generationId || status !== "pending") return result

  // Provider jobs continue independently; return their handle without polling.

  return buildMediaResultFromGetGeneration(await getGeneration(userId, generationId))
}

function buildMediaResultFromGetGeneration(snapshot: Awaited<ReturnType<typeof getGeneration>>) {
  const generation =
    snapshot.generation && typeof snapshot.generation === "object"
      ? (snapshot.generation as JsonObject)
      : ({} as JsonObject)
  const generationId = stringOrNull(generation.generationId)
  const status = stringOrNull(snapshot.status) || stringOrNull(generation.status) || "pending"
  const type = stringOrNull(generation.type)
  const url = stringOrNull(generation.url)
  const items = Array.isArray(snapshot.items) ? snapshot.items : []
  const model = stringOrNull(snapshot.model)
  const prompt = stringOrNull(snapshot.prompt)
  const error = stringOrNull(generation.error)

  return {
    statusCode: status === "completed" ? 200 : status === "failed" ? 500 : 202,
    generationId,
    mediaId: generationId ? mediaIdFor("generation", generationId) : null,
    generationIds: generationId ? [generationId] : [],
    status,
    type,
    model,
    prompt,
    url,
    pageUrl: generationId ? buildGenerationPageUrl(generationId) : null,
    openUrl: generationId ? buildGenerationPageUrl(generationId) : null,
    createdAt: stringOrNull(generation.createdAt),
    error,
    settings: buildSettings(model, prompt, null, items.length || 1),
    items,
  }
}

async function resolveGenerationUrl(userId: string, generationId: string) {
  const { generation } = await getGeneration(userId, generationId)
  if (!generation || typeof generation !== "object") return null
  const url = (generation as { url?: unknown }).url
  const storagePath = (generation as { storagePath?: unknown }).storagePath
  return {
    url: typeof url === "string" ? url : null,
    storagePath: typeof storagePath === "string" ? storagePath : null,
  }
}

async function resolveMediaReferences(userId: string, value: unknown) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error("referenceMedia must be an array")
  const references: Array<{ role: MediaReferenceRole; media: ResolvedMedia }> = []
  const roles = new Set<MediaReferenceRole>()

  for (const entry of value) {
    if (!isPlainObject(entry)) throw new Error("Each media reference must be an object")
    const mediaId = stringOrNull(entry.mediaId)
    const role = stringOrNull(entry.role) as MediaReferenceRole | null
    if (!mediaId || !role || !isMediaReferenceRole(role)) {
      throw new Error("Each media reference needs a valid mediaId and role")
    }
    if (role !== "reference_image" && roles.has(role)) {
      throw new Error(`Only one ${role} media reference is allowed`)
    }
    roles.add(role)
    references.push({ role, media: await resolveMediaId(userId, mediaId) })
  }

  return references
}

export async function resolveMediaId(userId: string, mediaId: string): Promise<ResolvedMedia> {
  const parsed = parseMediaId(mediaId)
  if (!parsed) throw new Error("Invalid mediaId. Use an ID returned by search_media or a generation result")
  const supabase = requireServiceRole()

  if (parsed.source === "upload") {
    const { data, error } = await supabase.from("uploads").select("id,bucket,storage_path,mime_type,original_filename").eq("id", parsed.id).eq("user_id", userId).maybeSingle()
    if (error || !data) throw new Error("Upload not found in this account")
    const type = String(data.mime_type).split("/")[0]
    if (!isMediaType(type)) throw new Error("Unsupported upload type")
    return { mediaId, source: "upload", sourceId: parsed.id, type, status: "ready", title: data.original_filename || "Uploaded media", url: await resolveStoredObjectUrl(supabase, data.bucket, data.storage_path) }
  }
  if (parsed.source === "asset") {
    const { data, error } = await supabase
      .from("assets")
      .select("id, user_id, asset_type, title, asset_url, thumbnail_url, upload_id, supabase_storage_path, visibility")
      .eq("id", parsed.id)
      .eq("user_id", userId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new Error("Media not found or not available to this account")
    const asset = data as AssetAccessRow & { id: string; asset_type: unknown; title: unknown }
    const type = isMediaType(asset.asset_type) ? asset.asset_type : null
    if (!type) throw new Error("Media has an unsupported type")
    return {
      mediaId: mediaIdFor("asset", asset.id),
      source: "asset",
      sourceId: asset.id,
      type,
      status: "ready",
      title: typeof asset.title === "string" ? asset.title : "Untitled asset",
      url: await resolveAssetAccessUrl(supabase, asset),
    }
  }

  const { generation } = await getGeneration(userId, parsed.id)
  const generationRow =
    generation && typeof generation === "object" ? (generation as Record<string, unknown>) : null
  const typeValue = generationRow?.type
  const type = isMediaType(typeValue) ? typeValue : null
  const status = generationRow ? stringOrNull(generationRow.status) : null
  const url = generationRow ? stringOrNull(generationRow.url) : null
  if (!type || status !== "completed" || !url) throw new Error("Generated media is not ready to use as a reference")
  return {
    mediaId: mediaIdFor("generation", parsed.id),
    source: "generation",
    sourceId: parsed.id,
    type,
    status,
    title: stringOrNull(generationRow?.prompt) || "Generated media",
    url,
  }
}

function assignReferenceUrl(body: JsonObject, key: string, url: string) {
  if (typeof body[key] === "string" && body[key] !== url) {
    throw new Error(`Use either ${key} or referenceMedia for that reference, not both`)
  }
  body[key] = url
}

function mapGeneration(row: Record<string, unknown>) {
  const storagePath = typeof row.supabase_storage_path === "string" ? row.supabase_storage_path : null
  const supabase = requireServiceRole()
  const url = storagePath
    ? supabase.storage.from("public-bucket").getPublicUrl(storagePath).data.publicUrl
    : null
  const generationId = String(row.id)
  const pageUrl = buildGenerationPageUrl(generationId)

  return {
    generationId: row.id,
    mediaId: mediaIdFor("generation", generationId),
    status: row.status || "completed",
    type: row.type,
    model: row.model,
    prompt: row.prompt,
    url,
    pageUrl,
    openUrl: pageUrl,
    storagePath,
    tool: row.tool ?? null,
    createdAt: row.created_at,
    finishedAt: row.finished_at ?? null,
    error: row.error_message ?? null,
    referenceImageStoragePaths: row.reference_images_supabase_storage_path ?? null,
    referenceVideoStoragePaths: row.reference_videos_supabase_storage_path ?? null,
    predictionId: row.replicate_prediction_id ?? row.fal_request_id ?? null,
  }
}

function generationToMediaItem(generation: Record<string, unknown>) {
  const kind = typeof generation.type === "string" ? generation.type : "image"
  const url = stringOrNull(generation.url)
  const status = stringOrNull(generation.status) || (url ? "completed" : "pending")
  const generationId = stringOrNull(generation.generationId) || stringOrNull(generation.id)
  const pageUrl =
    stringOrNull(generation.pageUrl) ||
    stringOrNull(generation.openUrl) ||
    (generationId ? buildGenerationPageUrl(generationId) : null)
  return {
    id: generationId,
    generationId,
    mediaId: stringOrNull(generation.mediaId) || (generationId ? mediaIdFor("generation", generationId) : null),
    status,
    kind,
    type: kind,
    mediaUrl: url,
    thumbnailUrl: url,
    downloadUrl: url,
    pageUrl,
    openUrl: pageUrl,
    mimeType: mimeTypeForKind(kind),
    model: stringOrNull(generation.model),
    prompt: stringOrNull(generation.prompt),
    error: stringOrNull(generation.error),
    createdAt: stringOrNull(generation.createdAt),
  }
}

function normalizeGenerationResponse(
  body: unknown,
  statusCode: number,
  fallback: { type?: string | null; model?: string | null; prompt?: string | null } = {},
) {
  if (!isPlainObject(body)) {
    const status = statusCode >= 400 ? "failed" : "completed"
    const base = {
      generationId: null,
      statusCode,
      status,
      type: fallback.type ?? null,
      model: fallback.model ?? null,
      prompt: fallback.prompt ?? null,
      url: null,
      raw: body,
    }
    return {
      ...base,
      settings: buildSettings(fallback.model ?? null, fallback.prompt ?? null, null, 1),
      items: [generationToMediaItem(base)],
    }
  }

  const generationId =
    stringOrNull(body.generationId) ||
    stringOrNull(body.id) ||
    (Array.isArray(body.generationIds) ? body.generationIds[0] : null)

  const url =
    stringOrNull(body.videoUrl) ||
    (isPlainObject(body.image) ? stringOrNull(body.image.url) : null) ||
    (isPlainObject(body.video) ? stringOrNull(body.video.url) : null) ||
    (isPlainObject(body.audio) ? stringOrNull(body.audio.url) : null) ||
    (Array.isArray(body.images) && isPlainObject(body.images[0]) ? stringOrNull(body.images[0].url) : null)

  const status = stringOrNull(body.status) || (statusCode >= 400 ? "failed" : statusCode === 202 ? "pending" : "completed")
  const type = inferResponseType(body) || fallback.type || null
  const model = stringOrNull(body.model) || (isPlainObject(body.usage) ? stringOrNull(body.usage.modelId) : null) || fallback.model || null
  const prompt = stringOrNull(body.prompt) || fallback.prompt || null
  const generationIds = Array.isArray(body.generationIds) ? body.generationIds : generationId ? [generationId] : []
  const mediaItems = extractMediaItems(body, {
    generationId,
    generationIds,
    status,
    type,
    model,
    prompt,
    url,
    error: stringOrNull(body.error) || stringOrNull(body.message),
  })

  return {
    statusCode,
    generationId,
    mediaId: generationId ? mediaIdFor("generation", generationId) : null,
    generationIds,
    status,
    type,
    model,
    prompt,
    url,
    pageUrl: generationId ? buildGenerationPageUrl(generationId) : null,
    openUrl: generationId ? buildGenerationPageUrl(generationId) : null,
    createdAt: stringOrNull(body.createdAt),
    error: stringOrNull(body.error) || stringOrNull(body.message),
    settings: buildSettings(model, prompt, optionsFromBody(body), mediaItems.length || 1),
    items: mediaItems,
    result: body,
  }
}

function extractMediaItems(
  body: JsonObject,
  fallback: {
    generationId: string | null
    generationIds: unknown[]
    status: string
    type: string | null
    model: string | null
    prompt: string | null
    url: string | null
    error: string | null
  },
) {
  const items: JsonObject[] = []
  const images = Array.isArray(body.images) ? body.images : []
  images.forEach((image, index) => {
    const imageUrl = isPlainObject(image) ? stringOrNull(image.url) : stringOrNull(image)
    items.push(buildMediaItem({
      id: stringOrNull(fallback.generationIds[index]) || fallback.generationId,
      status: fallback.status,
      type: "image",
      url: imageUrl,
      model: fallback.model,
      prompt: fallback.prompt,
      error: fallback.error,
      createdAt: stringOrNull(body.createdAt),
    }))
  })

  if (items.length === 0) {
    items.push(buildMediaItem({
      id: fallback.generationId,
      status: fallback.status,
      type: fallback.type,
      url: fallback.url,
      model: fallback.model,
      prompt: fallback.prompt,
      error: fallback.error,
      createdAt: stringOrNull(body.createdAt),
    }))
  }

  return items
}

function buildMediaItem(input: {
  id: string | null
  status: string
  type: string | null
  url: string | null
  model: string | null
  prompt: string | null
  error: string | null
  createdAt: string | null
}) {
  const kind = input.type || "image"
  const pageUrl = input.id ? buildGenerationPageUrl(input.id) : null
  return {
    id: input.id,
    generationId: input.id,
    mediaId: input.id ? mediaIdFor("generation", input.id) : null,
    status: input.status,
    kind,
    type: kind,
    mediaUrl: input.url,
    thumbnailUrl: input.url,
    downloadUrl: input.url,
    pageUrl,
    openUrl: pageUrl,
    mimeType: mimeTypeForKind(kind),
    model: input.model,
    prompt: input.prompt,
    error: input.error,
    createdAt: input.createdAt,
  }
}

function buildSettings(model: string | null, prompt: string | null, options: JsonObject | null, count: number) {
  void prompt
  return {
    model,
    aspectRatio: stringOrNull(options?.aspect_ratio) || stringOrNull(options?.aspectRatio),
    quality: stringOrNull(options?.quality) || stringOrNull(options?.resolution),
    count,
  }
}

function optionsFromBody(body: JsonObject) {
  if (isPlainObject(body.options)) return body.options
  if (isPlainObject(body.input)) return body.input
  return body
}

async function safeJson(response: Response) {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text }
  }
}

function requireServiceRole() {
  const supabase = createServiceRoleClient()
  if (!supabase) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for MCP")
  return supabase
}

function generationListSchema(options: { includeSearch?: boolean } = {}) {
  return {
    type: "object",
    properties: {
      ...(options.includeSearch ? { search: { type: "string" } } : {}),
      type: { type: "string", enum: ["image", "video", "audio"] },
      model: { type: "string" },
      status: { type: "string" },
      tool: { type: "string" },
      limit: { type: "integer", minimum: 1, maximum: 50 },
      offset: { type: "integer", minimum: 0 },
    },
    additionalProperties: false,
  }
}

function mediaSearchSchema() {
  return {
    type: "object",
    properties: {
      offset: { type: "integer", minimum: 0 },
      search: {
        type: "string",
        description: "Words from an asset title, description, tags, generation prompt, or model.",
      },
      type: { type: "string", enum: ["image", "video", "audio"] },
      source: { type: "string", enum: ["asset", "generation"] },
      category: {
        type: "string",
        description: "Asset library category filter, e.g. character for face references.",
      },
      limit: { type: "integer", minimum: 1, maximum: 40 },
    },
    additionalProperties: false,
  }
}

function characterListSchema() {
  return {
    type: "object",
    properties: {
      offset: { type: "integer", minimum: 0 },
      search: {
        type: "string",
        description: "Optional filter by character name or tag. Omit to list every saved character.",
      },
      limit: {
        type: "integer",
        minimum: 1,
        maximum: 50,
        description: "Maximum characters to return. Defaults to 50.",
      },
    },
    additionalProperties: false,
  }
}

function characterMediaItemSchema() {
  return {
    type: "object",
    properties: {
      mediaId: { type: "string" },
      source: { type: "string", enum: ["asset"] },
      type: { type: "string", enum: ["image"] },
      status: { type: "string" },
      title: { type: "string" },
      description: { type: ["string", "null"] },
      category: { type: "string" },
      tags: { type: "array" },
      previewUrl: { type: ["string", "null"] },
      pageUrl: { type: ["string", "null"] },
      createdAt: { type: ["string", "null"] },
    },
    required: [
      "mediaId",
      "source",
      "type",
      "status",
      "title",
      "description",
      "category",
      "tags",
      "previewUrl",
      "pageUrl",
      "createdAt",
    ],
    additionalProperties: false,
  }
}

function characterListOutputSchema() {
  return {
    type: "object",
    properties: {
      pagination: { type: "object" },
      guidance: { type: "string" },
      characters: {
        type: "array",
        items: characterMediaItemSchema(),
      },
      total: { type: "integer" },
      media: {
        type: "array",
        items: characterMediaItemSchema(),
        description: "Alias of characters for shared media formatters.",
      },
    },
    required: ["characters", "total", "media"],
    additionalProperties: false,
  }
}

function generateImageSchema() {
  return {
    type: "object",
    properties: {
      characterId: { type: "string", description: "Saved character asset UUID or mediaId." },
      characterName: { type: "string", description: "Saved character name. Ambiguous names require choosing a returned ID." },
      idempotencyKey: { type: "string", minLength: 8, maxLength: 128, description: "Reuse this key when retrying the same intended generation." },
      prompt: { type: "string" },
      model: { type: "string" },
      referenceImageUrls: { type: "array", items: { type: "string" } },
      sourceGenerationId: { type: "string" },
      referenceMedia: mediaReferenceSchema(),
      options: { type: "object", additionalProperties: true },
    },
    required: ["prompt"],
    additionalProperties: false,
  }
}

function generateVideoSchema() {
  return {
    type: "object",
    properties: {
      characterId: { type: "string", description: "Saved character asset UUID or mediaId." },
      characterName: { type: "string", description: "Saved character name. Ambiguous names require choosing a returned ID." },
      idempotencyKey: { type: "string", minLength: 8, maxLength: 128, description: "Reuse this key when retrying the same intended generation." },
      prompt: { type: "string" },
      model: { type: "string" },
      image: { type: "string" },
      first_frame_image: { type: "string" },
      last_frame_image: { type: "string" },
      video: { type: "string" },
      reference_video: { type: "string" },
      sourceGenerationId: { type: "string" },
      referenceMedia: mediaReferenceSchema(),
      options: { type: "object", additionalProperties: true },
    },
    required: ["model"],
    additionalProperties: false,
  }
}

function generateAudioSchema() {
  return {
    type: "object",
    properties: {
      idempotencyKey: { type: "string", minLength: 8, maxLength: 128 },
      text: { type: "string" },
      provider: { type: "string" },
      model: { type: "string" },
      voice: { type: "string" },
      stylePrompt: { type: "string" },
      languageCode: { type: "string" },
      options: { type: "object", additionalProperties: true },
    },
    required: ["text"],
    additionalProperties: false,
  }
}

function accountOutputSchema() {
  return {
    type: "object",
    properties: {
      account: {
        type: "object",
        properties: {
          id: { type: "string" },
          email: { type: ["string", "null"] },
          credits: { type: ["number", "null"] },
          isPro: { type: "boolean" },
        },
        required: ["id", "email", "credits", "isPro"],
        additionalProperties: false,
      },
    },
    required: ["account"],
    additionalProperties: false,
  }
}

function modelsOutputSchema() {
  return {
    type: "object",
    properties: {
      total: { type: "integer" },
      groups: {
        type: "object",
        additionalProperties: { type: "integer" },
      },
      models: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: {},
            identifier: { type: "string" },
            label: { type: "string" },
            name: { type: "string" },
            description: { type: ["string", "null"] },
            kind: { type: "string" },
            type: { type: "string" },
            provider: { type: ["string", "null"] },
            badges: { type: "array", items: { type: "string" } },
            modelCost: { type: ["number", "null"] },
            modelCostPerSecond: { type: ["number", "null"] },
            supportsReferenceImage: { type: "boolean" },
            supportsReferenceVideo: { type: "boolean" },
            supportsReferenceAudio: { type: "boolean" },
            supportsFirstFrame: { type: "boolean" },
            supportsLastFrame: { type: "boolean" },
            aspectRatios: { type: "array", items: { type: "string" } },
            defaultAspectRatio: { type: ["string", "null"] },
            durationOptions: {},
            maxImages: {},
            parameters: {},
            defaultSettings: {
              type: "object",
              properties: {
                aspectRatio: { type: ["string", "null"] },
              },
              required: ["aspectRatio"],
              additionalProperties: true,
            },
          },
          required: [
            "id",
            "identifier",
            "label",
            "name",
            "description",
            "kind",
            "type",
            "provider",
            "badges",
            "modelCost",
            "modelCostPerSecond",
            "supportsReferenceImage",
            "supportsReferenceVideo",
            "supportsReferenceAudio",
            "supportsFirstFrame",
            "supportsLastFrame",
            "aspectRatios",
            "defaultAspectRatio",
            "durationOptions",
            "maxImages",
            "parameters",
            "defaultSettings",
          ],
          additionalProperties: true,
        },
      },
    },
    required: ["models", "total", "groups"],
    additionalProperties: true,
  }
}

function generationListOutputSchema() {
  return {
    type: "object",
    properties: {
      generations: {
        type: "array",
        items: generationSchema(),
      },
      items: {
        type: "array",
        items: mediaItemSchema(),
      },
      pagination: {
        type: "object",
        properties: {
          limit: { type: "integer" },
          offset: { type: "integer" },
          returned: { type: "integer" },
          hasMore: { type: "boolean" },
        },
        required: ["limit", "offset", "returned", "hasMore"],
        additionalProperties: false,
      },
    },
    required: ["generations", "items", "pagination"],
    additionalProperties: false,
  }
}

function mediaSearchOutputSchema() {
  return {
    type: "object",
    properties: {
      pagination: { type: "object" },
      guidance: { type: "string" },
      media: {
        type: "array",
        items: {
          type: "object",
          properties: {
            mediaId: { type: "string" },
            source: { type: "string", enum: ["asset", "generation"] },
            type: { type: "string", enum: ["image", "video", "audio"] },
            status: { type: "string" },
            title: { type: "string" },
            description: { type: ["string", "null"] },
            category: { type: ["string", "null"] },
            tags: { type: "array" },
            previewUrl: { type: ["string", "null"] },
            pageUrl: { type: ["string", "null"] },
            createdAt: { type: ["string", "null"] },
          },
          required: [
            "mediaId",
            "source",
            "type",
            "status",
            "title",
            "description",
            "category",
            "tags",
            "previewUrl",
            "pageUrl",
            "createdAt",
          ],
          additionalProperties: false,
        },
      },
    },
    required: ["media"],
    additionalProperties: false,
  }
}

function generationOutputSchema() {
  return {
    type: "object",
    properties: {
      generation: generationSchema(),
      items: { type: "array", items: mediaItemSchema() },
      prompt: { type: ["string", "null"] },
      model: { type: ["string", "null"] },
      status: { type: ["string", "null"] },
    },
    required: ["generation", "items", "prompt", "model", "status"],
    additionalProperties: false,
  }
}

function generatedMediaOutputSchema() {
  return {
    type: "object",
    properties: {
      statusCode: { type: "integer" },
      generationId: { type: ["string", "null"] },
      mediaId: { type: ["string", "null"] },
      generationIds: { type: "array" },
      status: { type: "string" },
      type: { type: ["string", "null"] },
      model: { type: ["string", "null"] },
      prompt: { type: ["string", "null"] },
      url: { type: ["string", "null"] },
      pageUrl: { type: ["string", "null"] },
      openUrl: { type: ["string", "null"] },
      createdAt: { type: ["string", "null"] },
      error: { type: ["string", "null"] },
      settings: settingsSchema(),
      items: { type: "array", items: mediaItemSchema() },
      result: {},
      raw: {},
    },
    required: ["statusCode", "status", "type", "model", "prompt", "items", "settings"],
    additionalProperties: true,
  }
}

function generationSchema() {
  return {
    type: "object",
    properties: {
      mediaId: { type: "string" },
      pageUrl: { type: "string" },
      openUrl: { type: "string" },
      generationId: {},
      status: {},
      type: {},
      model: {},
      prompt: {},
      url: { type: ["string", "null"] },
      storagePath: { type: ["string", "null"] },
      tool: {},
      createdAt: {},
      finishedAt: {},
      error: {},
      referenceImageStoragePaths: {},
      referenceVideoStoragePaths: {},
      predictionId: {},
    },
    required: [
      "generationId",
      "mediaId",
      "status",
      "type",
      "model",
      "prompt",
      "url",
      "storagePath",
      "tool",
      "createdAt",
      "finishedAt",
      "error",
      "referenceImageStoragePaths",
      "referenceVideoStoragePaths",
      "predictionId",
    ],
    additionalProperties: false,
  }
}

function mediaItemSchema() {
  return {
    type: "object",
    properties: {
      id: { type: ["string", "null"] },
      generationId: { type: ["string", "null"] },
      mediaId: { type: ["string", "null"] },
      status: { type: "string" },
      kind: { type: "string" },
      type: { type: "string" },
      mediaUrl: { type: ["string", "null"] },
      thumbnailUrl: { type: ["string", "null"] },
      downloadUrl: { type: ["string", "null"] },
      pageUrl: { type: ["string", "null"] },
      openUrl: { type: ["string", "null"] },
      mimeType: { type: ["string", "null"] },
      model: { type: ["string", "null"] },
      prompt: { type: ["string", "null"] },
      error: { type: ["string", "null"] },
      createdAt: { type: ["string", "null"] },
    },
    required: [
      "id",
      "generationId",
      "mediaId",
      "status",
      "kind",
      "type",
      "mediaUrl",
      "thumbnailUrl",
      "downloadUrl",
      "pageUrl",
      "openUrl",
      "mimeType",
      "model",
      "prompt",
      "error",
      "createdAt",
    ],
    additionalProperties: false,
  }
}

function settingsSchema() {
  return {
    type: "object",
    properties: {
      model: { type: ["string", "null"] },
      aspectRatio: { type: ["string", "null"] },
      quality: { type: ["string", "null"] },
      count: { type: "integer" },
    },
    required: ["model", "aspectRatio", "quality", "count"],
    additionalProperties: false,
  }
}

function mediaReferenceSchema() {
  return {
    type: "array",
    items: {
      type: "object",
      properties: {
        mediaId: { type: "string", description: "Stable media ID returned by search_media or a generation result." },
        role: { type: "string", enum: ["reference_image", "first_frame", "last_frame", "reference_video", "reference_audio"] },
      },
      required: ["mediaId", "role"],
      additionalProperties: false,
    },
  }
}

function readOnlyAnnotations() {
  return {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  }
}

function billableGenerationAnnotations() {
  return {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
    idempotentHint: false,
  }
}

function clampInt(value: unknown, min: number, max: number, fallback: number) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(min, Math.min(max, Math.floor(parsed)))
}

function isMediaType(value: unknown): value is "image" | "video" | "audio" {
  return value === "image" || value === "video" || value === "audio"
}

function isMediaReferenceRole(value: string): value is MediaReferenceRole {
  return ["reference_image", "first_frame", "last_frame", "reference_video", "reference_audio"].includes(value)
}

function mediaIdFor(source: "asset" | "generation" | "upload", id: string) {
  return `med_${source}_${id}`
}

function parseMediaId(value: string): { source: "asset" | "generation" | "upload"; id: string } | null {
  const match = /^med_(asset|generation|upload)_([a-zA-Z0-9-]+)$/.exec(value)
  if (!match) return null
  return { source: match[1] as "asset" | "generation" | "upload", id: match[2] }
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`).replace(/[,()]/g, " ")
}

function isPlainObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function stringOrNull(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null
}

function appendString(form: FormData, key: string, value: unknown) {
  if (typeof value === "string" && value.length > 0) {
    form.set(key, value)
  }
}

function appendOptionsToForm(form: FormData, options: unknown) {
  if (!isPlainObject(options)) return
  for (const [key, value] of Object.entries(options)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      form.set(key, String(value))
    }
  }
}

function copyString(source: JsonObject, target: JsonObject, key: string) {
  if (typeof source[key] === "string" && String(source[key]).length > 0) {
    target[key] = source[key]
  }
}

function collectStringArray(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
}

function stringArray(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
}

function groupCounts(values: string[]) {
  return values.reduce<Record<string, number>>((groups, value) => {
    groups[value] = (groups[value] || 0) + 1
    return groups
  }, {})
}

function mimeTypeForKind(kind: string) {
  if (kind === "video") return "video/mp4"
  if (kind === "audio") return "audio/mpeg"
  if (kind === "image") return "image/png"
  return null
}

function inferResponseType(body: JsonObject) {
  if (body.image || body.images) return "image"
  if (body.video || body.videoUrl) return "video"
  if (body.audio) return "audio"
  return null
}

async function getCharacter(userId: string, args: JsonObject) {
  if (typeof args.characterId === "string") {
    const id = args.characterId.replace(/^med_asset_/, "")
    const { data, error } = await requireServiceRole().from("assets").select("*").eq("user_id", userId).eq("id", id).eq("category", "character").eq("asset_type", "image").maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return { status: "not_found", characters: [], guidance: "Character not found in this account. Call list_characters and get_account." }
    const media = await resolveMediaId(userId, `med_asset_${id}`)
    return { status: "resolved", character: { ...media, characterId: id, description: data.description, tags: data.tags }, referenceMedia: [{ mediaId: media.mediaId, role: "reference_image" }] }
  }
  const roster = await listCharacters(userId, { search: args.name, limit: 50 })
  const exact = roster.characters.filter(item => String(item.title).toLocaleLowerCase() === String(args.name || "").trim().toLocaleLowerCase())
  const matches = exact.length ? exact : roster.characters
  if (matches.length === 1 && (exact.length === 1 || !roster.pagination.hasMore)) return getCharacter(userId, { characterId: String(matches[0].mediaId) })
  return { status: matches.length ? "needs_clarification" : "not_found", ...roster, guidance: matches.length ? "Choose a characterId/mediaId from the matches; do not guess between people with similar names." : roster.guidance }
}

async function searchModels(args: JsonObject) {
  const catalog = await listModels({})
  const terms = String(args.query || "").toLowerCase().split(/\s+/).filter(Boolean)
  const models = catalog.models.filter(model => (!args.type || model.type === args.type) && (!args.referenceImage || model.supportsReferenceImage || model.supportsFirstFrame) && terms.every(term => JSON.stringify(model).toLowerCase().includes(term)))
  const limit = clampInt(args.limit, 1, 30, 8)
  return { models: models.slice(0, limit), total: models.length, guidance: "Call get_model_schema for exact supported settings and preflight_generation before spending credits." }
}

async function loadModel(identifier: string) {
  const { data, error } = await requireServiceRole().from("models").select("*").eq("identifier", identifier).eq("is_active", true).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data || !filterPublicCatalogModels([data]).length) throw new Error("Model is unavailable. Use search_models for active alternatives.")
  return data as JsonObject
}

async function getModelSchema(identifier: string) {
  const model = await loadModel(identifier)
  return { model: identifier, name: model.name, type: model.type, optionsSchema: modelOptionsSchema(model), usageGuide: parseAgentUsageGuide(model.agent_usage), referenceSupport: { image: Boolean(model.supports_reference_image), firstFrame: Boolean(model.supports_first_frame), lastFrame: Boolean(model.supports_last_frame), video: Boolean(model.supports_reference_video), audio: Boolean(model.supports_reference_audio) }, pricing: { creditsPerOutput: model.model_cost ?? null, creditsPerSecond: model.model_cost_per_second ?? null }, guidance: "Top-level prompt/model/referenceMedia identify the request. Put model-specific settings in options. Preflight computes a settings-aware estimate." }
}

async function prepareGenerationArgs(userId: string, kind: "image" | "video", input: JsonObject) {
  const args = { ...input, options: isPlainObject(input.options) ? { ...input.options } : {} }
  const model = await loadModel(String(input.model || (kind === "image" ? DEFAULT_IMAGE_MODEL_IDENTIFIER : "")))
  if (model.type !== kind) throw new Error(`Choose a ${kind} model with search_models`)
  const options = args.options as JsonObject
  if (options.aspectRatio !== undefined && options.aspect_ratio === undefined) { options.aspect_ratio = options.aspectRatio; delete options.aspectRatio }
  const schema = modelOptionsSchema(model)
  const issue = validateSchema(schema, options)
  if (issue) throw new Error(`${issue}. Call get_model_schema for ${model.identifier}.`)
  const references = Array.isArray(input.referenceMedia) ? [...input.referenceMedia] : []
  if (input.characterId || input.characterName) {
    const character = await getCharacter(userId, input.characterId ? { characterId: input.characterId } : { name: input.characterName })
    if (!("character" in character) || !character.character) throw new Error(JSON.stringify(character))
    references.push({ mediaId: character.character.mediaId, role: kind === "video" && !model.supports_reference_image && model.supports_first_frame ? "first_frame" : "reference_image" })
  }
  for (const raw of references) {
    if (!isPlainObject(raw)) throw new Error("Each reference needs mediaId and role")
    const support = { reference_image: "supports_reference_image", first_frame: "supports_first_frame", last_frame: "supports_last_frame", reference_video: "supports_reference_video", reference_audio: "supports_reference_audio" }[String(raw.role)]
    if (!support || !model[support]) throw new Error(`${model.identifier} does not support ${raw.role}; choose a compatible model with search_models.`)
  }
  // Resolve ownership and availability before any billable submission.
  await resolveMediaReferences(userId, references)
  return { ...args, model: model.identifier, referenceMedia: references }
}

async function preflightGeneration(userId: string, args: JsonObject) {
  const kind = args.type === "video" ? "video" : "image"
  const normalized = await prepareGenerationArgs(userId, kind, args)
  const model = await loadModel(String(normalized.model))
  const { resolveGenerationPricingQuote } = await import("@/lib/generation-pricing")
  const quote = resolveGenerationPricingQuote({ model: model as unknown as Parameters<typeof resolveGenerationPricingQuote>[0]["model"], parameters: normalized.options as Record<string, string | number | boolean | null>, outputCount: Number(normalized.options?.num_outputs || 1) })
  const { data, error } = await requireServiceRole().from("profiles").select("credits").eq("id", userId).maybeSingle()
  if (error) throw new Error("Could not verify credit balance")
  return { valid: true, normalized, estimatedCredits: quote.quotedCredits, availableCredits: data?.credits ?? null, enoughCredits: typeof data?.credits === "number" ? data.credits >= quote.quotedCredits : null, estimateOnly: true, guidance: "No generation has been started. Duration-dependent jobs may have a different final cost." }
}

const textInput = { type: "string", minLength: 1, maxLength: 200 }
const openOutput = { type: "object", additionalProperties: true }
function additionalTool(name: string, description: string, scopes: string[], properties: JsonObject, required: string[] = []): ToolDefinition {
  return { name, title: name.replaceAll("_", " "), description, scopes, inputSchema: { type: "object", properties, required, additionalProperties: false }, outputSchema: openOutput, annotations: readOnlyAnnotations() }
}
MCP_TOOLS.push(
  ...WORKSPACE_TOOLS,
  ...MEDIA_TOOLS,
  additionalTool("get_operation", "Recover the result of a submitted generation or asset creation using its operationId. Poll this instead of creating duplicate work.", [], { operationId: textInput }, ["operationId"]),
  additionalTool("get_character", "Find a saved character by name or ID and return a ready-to-use reference. Returns candidates when the name is ambiguous; never invent a character ID.", ["assets:read"], { name: textInput, characterId: textInput }),
  additionalTool("get_media", "Resolve a stable mediaId to a fresh usable URL. Use for expired links and before reusing saved media.", ["assets:read", "generations:read"], { mediaId: textInput }, ["mediaId"]),
  additionalTool("search_models", "Find compatible active models by use case, media type and image-reference support. Prefer this over loading the entire catalog.", ["models:read"], { query: textInput, type: { enum: ["image", "video", "audio", "upscale"] }, referenceImage: { type: "boolean" }, limit: { type: "integer", minimum: 1, maximum: 30 } }),
  additionalTool("get_model_schema", "Get exact model options, reference capabilities, pricing and usage guidance before generation.", ["models:read"], { model: textInput }, ["model"]),
  additionalTool("preflight_generation", "Validate an image/video request, resolve its character/references and estimate credits without generating anything.", ["models:read", "assets:read", "generations:read", "account:read"], { type: { enum: ["image", "video"] }, model: textInput, prompt: { type: "string" }, options: { type: "object" }, characterId: textInput, characterName: textInput, referenceMedia: mediaReferenceSchema() }, ["type", "model"]),
)

// Mutation results can be a durable operation handle before their final tool result.
for (const tool of MCP_TOOLS) {
  if (["generate_image", "generate_video", "generate_audio", "create_character", "create_asset", "prepare_social_post"].includes(tool.name)) {
    tool.outputSchema = { type: "object", anyOf: [tool.outputSchema, { type: "object", properties: { operationId: { type: "string" }, status: { type: "string" } }, required: ["operationId", "status"], additionalProperties: true }] }
    tool.inputSchema.required = [...new Set([...(tool.inputSchema.required as string[] || []), "idempotencyKey"])]
  }
}

export function assertMcpReferenceScopes(options: { name: string; args: JsonObject; auth: McpAuthContext }) {
  const requiredReads: Array<"assets:read" | "generations:read"> = []
  if (["create_asset", "create_character", "save_asset"].includes(options.name) || options.name.startsWith("generate_")) {
    if (options.args.characterId || options.args.characterName || options.args.assetId || options.args.uploadId || options.args.mediaId || options.args.referenceMedia) requiredReads.push("assets:read")
    if (options.args.generationId || options.args.sourceGenerationId || options.args.mediaId || options.args.referenceMedia) requiredReads.push("generations:read")
  }
  if (requiredReads.some(scope => !options.auth.scopes.includes(scope))) throw new McpAuthError("Allow access to saved media before using it as a reference", 403, requiredReads)
}
