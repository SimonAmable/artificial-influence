import { z } from "zod"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { createGetBrandContextTool } from "@/lib/chat/tools/get-brand-context"
import { createSearchVoicesTool } from "@/lib/chat/tools/search-voices"
import { createSaveGenerationAsAssetTool } from "@/lib/chat/tools/save-generation-as-asset"
import { createListSocialConnectionsTool } from "@/lib/chat/tools/list-social-connections"
import type { McpAuthContext } from "./auth"

const draftSchema = z.object({ provider: z.enum(["instagram", "tiktok", "telegram"]), connectionId: z.string().min(1), mediaIds: z.array(z.string().min(1)).min(1).max(10), caption: z.string().max(2200).optional(), idempotencyKey: z.string().min(8).max(128) })
const definitions = [
  { name: "prepare_social_post", title: "Prepare a social draft", description: "Create a draft for a connected account using owned media IDs. Never publishes or schedules. The user reviews and publishes in UniCan. Reuse idempotencyKey for retries.", scopes: ["social:write", "assets:read", "generations:read"], schema: draftSchema },
  { name: "get_brand_context", title: "Get brand context", description: "Read saved brand guidelines, colors, voice and reference context. Omit brandName to discover available brands.", scopes: ["brands:read"], schema: z.object({ brandName: z.string().min(1).max(120).optional() }) },
  { name: "search_voices", title: "Search voices", description: "Find exact voice IDs by voice qualities, language or provider before generating speech.", scopes: ["models:read"], schema: z.object({ query: z.string().max(120).optional(), provider: z.enum(["inworld", "google"]).optional(), languageCodes: z.array(z.string().min(2).max(32)).max(8).optional(), source: z.enum(["SYSTEM", "IVC", "PVC"]).optional(), limit: z.number().int().min(1).max(12).optional() }) },
  { name: "save_asset", title: "Save or update an asset", description: "Save a completed generation as a reusable private library asset, or update an existing asset's name, category and tags. Use category character to save a face. Set confirmed only when the user requested saving or updating.", scopes: ["assets:write"], schema: z.object({ generationId: z.string().uuid().optional(), assetId: z.string().uuid().optional(), confirmed: z.literal(true), category: z.enum(["character", "scene", "shorts", "element"]).optional(), title: z.string().min(1).max(120).optional(), description: z.string().max(8000).optional(), tags: z.array(z.string().max(40)).max(12).optional() }) },
  { name: "list_social_connections", title: "List social accounts", description: "Find connected Instagram, TikTok or Telegram accounts before preparing a post. Never guess between multiple accounts.", scopes: ["social:read"], schema: z.object({ provider: z.enum(["instagram", "tiktok", "telegram"]).optional() }) },
]
export const WORKSPACE_TOOLS = definitions.map(({ schema, ...definition }) => ({ ...definition, inputSchema: z.toJSONSchema(schema), outputSchema: { type: "object", additionalProperties: true }, annotations: { readOnlyHint: !["save_asset", "prepare_social_post"].includes(definition.name), destructiveHint: false, idempotentHint: definition.name !== "save_asset", openWorldHint: false } }))

export async function callWorkspaceTool(name: string, args: Record<string, unknown>, auth: McpAuthContext) {
  const supabase = createServiceRoleClient()
  if (!supabase) throw new Error("UniCan is temporarily unavailable")
  const options = { supabase, userId: auth.user.id }
  if (name === "prepare_social_post") {
    const input = draftSchema.parse(args)
    const { resolveMediaId } = await import("./tools")
    const media = await Promise.all(input.mediaIds.map(id => resolveMediaId(auth.user.id, id)))
    if (media.some(item => !item.url || !["image", "video"].includes(item.type))) throw new Error("A social draft requires ready image or video media")
    const { prepareSocialPost } = await import("@/lib/chat/tools/prepare-social-post")
    const common = { action: "draft" as const, connectionId: input.connectionId, caption: input.caption }
    const items = media.map(item => ({ url: item.url!, kind: item.type as "image" | "video" }))
    if (input.provider === "tiktok" && media.some(item => item.type !== "image") && media.length > 1) throw new Error("TikTok supports a single video or a set of photos")
    const prepared = input.provider === "instagram" ? { ...common, provider: "instagram" as const, mediaType: media.length > 1 ? "carousel" as const : media[0].type === "video" ? "reel" as const : "image" as const, mediaUrl: media[0].url!, ...(media.length > 1 ? { carouselItems: items } : {}) } : input.provider === "telegram" ? { ...common, provider: "telegram" as const, mediaUrl: media[0].url!, ...(media.length > 1 ? { carouselItems: items } : { assetKind: items[0].kind }) } : { ...common, provider: "tiktok" as const, mode: "upload" as const, postType: media[0].type === "image" ? "photo" as const : "video" as const, mediaUrl: media[0].url!, ...(media[0].type === "image" ? { photoItems: items.map(item => item.url) } : {}) }
    return prepareSocialPost({ ...options, input: prepared })
  }
  const factory = name === "get_brand_context" ? createGetBrandContextTool(options) : name === "search_voices" ? createSearchVoicesTool(options) : name === "save_asset" ? createSaveGenerationAsAssetTool(options) : name === "list_social_connections" ? createListSocialConnectionsTool(options) : null
  if (!factory?.execute) throw new Error("Unknown workspace tool")
  // Preserve each shared tool's refinements as well as the public JSON Schema.
  const schema = factory.inputSchema as z.ZodType
  const input = schema.parse(args)
  const execute = factory.execute as unknown as (input: unknown, context: { toolCallId: string; messages: [] }) => Promise<unknown>
  const result = await execute(input, { toolCallId: `mcp-${crypto.randomUUID()}`, messages: [] })
  if (name === "save_asset" && result && typeof result === "object" && "asset" in result) {
    const asset = result.asset as { id?: string }
    return { ...result, mediaId: asset.id ? `med_asset_${asset.id}` : null }
  }
  return result
}
