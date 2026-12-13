import { NextRequest, NextResponse } from "next/server"
import { ASSET_CATEGORIES, inferStoragePathFromUrl, normalizeTags } from "@/lib/assets/library"
import {
  parseOptionalPrivateVoiceId,
  resolveVoiceAttachmentUpdate,
} from "@/lib/assets/private-voice"
import type { AssetCategory, AssetType, AssetVisibility } from "@/lib/assets/types"
import { mapAssetRowWithFreshUrl, mapAssetRowsWithFreshUrls } from "@/lib/assets/map-asset-row"
import { getAuthenticatedRequestContext } from "@/lib/server/request-auth"
import { createClient } from "@/lib/supabase/server"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { resolveStoredObjectUrl } from "@/lib/uploads/server"

function parseLimit(rawLimit: string | null) {
  const parsed = Number.parseInt(rawLimit ?? "100", 10)
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 100
  }

  return Math.min(Math.floor(parsed), 300)
}

function parseOffset(rawOffset: string | null) {
  const parsed = Number.parseInt(rawOffset ?? "0", 10)
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0
  }

  return Math.floor(parsed)
}

export async function GET(request: NextRequest) {
  try {
    const { supabase, user, error: authError } = await getAuthenticatedRequestContext(request, ["assets:write"])

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 })
    }

    const searchParams = request.nextUrl.searchParams
    const visibility = searchParams.get("visibility") as AssetVisibility | null
    const category = searchParams.get("category") as AssetCategory | null
    const sourceNodeType = searchParams.get("sourceNodeType")
    const search = (searchParams.get("search") || "").trim().toLowerCase()
    const limit = parseLimit(searchParams.get("limit"))
    const offset = parseOffset(searchParams.get("offset"))

    let query = supabase
      .from("assets")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1)

    if (visibility === "private" || visibility === "public") {
      query = query.eq("visibility", visibility)
    }

    if (category) {
      query = query.eq("category", category)
    }

    if (sourceNodeType) {
      query = query.eq("source_node_type", sourceNodeType)
    }

    const { data, error } = await query
    if (error) {
      console.error("[assets] GET failed:", error)
      return NextResponse.json({ error: "Failed to fetch assets", message: error.message }, { status: 500 })
    }

    const rows = (data || []).filter((row) => {
      if (!search) return true
      const title = String(row.title || "").toLowerCase()
      const tags = Array.isArray(row.tags) ? (row.tags as string[]).join(" ").toLowerCase() : ""
      return title.includes(search) || tags.includes(search)
    })

    let total = offset + rows.length
    let hasMore = rows.length === limit

    if (!search) {
      let countQuery = supabase
        .from("assets")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)

      if (visibility === "private" || visibility === "public") {
        countQuery = countQuery.eq("visibility", visibility)
      }

      if (category) {
        countQuery = countQuery.eq("category", category)
      }

      if (sourceNodeType) {
        countQuery = countQuery.eq("source_node_type", sourceNodeType)
      }

      const { count, error: countError } = await countQuery
      if (countError) {
        console.error("[assets] GET count failed:", countError)
        return NextResponse.json(
          { error: "Failed to fetch assets", message: countError.message },
          { status: 500 },
        )
      }

      total = count ?? 0
      hasMore = offset + rows.length < total
    }

    const storageClient = createServiceRoleClient() ?? supabase
    const siteOrigin = request.nextUrl.origin
    const assets = await mapAssetRowsWithFreshUrls(
      storageClient,
      rows as Record<string, unknown>[],
      siteOrigin,
    )

    return NextResponse.json({
      assets,
      pagination: {
        limit,
        offset,
        returned: rows.length,
        total,
        hasMore,
      },
    })
  } catch (error) {
    console.error("[assets] GET exception:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized. Please log in." }, { status: 401 })
    }

    const body = await request.json()
    const title = String(body.title || "").trim()
    const url = String(body.url || "").trim()
    const assetType = body.assetType as AssetType
    const category = body.category as AssetCategory
    const visibility = (body.visibility ?? "private") as AssetVisibility

    if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 })
    if (!url) return NextResponse.json({ error: "URL is required" }, { status: 400 })
    if (!["image", "video", "audio"].includes(assetType)) {
      return NextResponse.json({ error: "Invalid asset type" }, { status: 400 })
    }
    if (!ASSET_CATEGORIES.includes(category)) {
      return NextResponse.json({ error: "Invalid category" }, { status: 400 })
    }
    if (!["private", "public"].includes(visibility)) {
      return NextResponse.json({ error: "Invalid visibility" }, { status: 400 })
    }
    if (visibility === "public") {
      return NextResponse.json({ error: "Public assets are disabled" }, { status: 400 })
    }

    const tags = normalizeTags(Array.isArray(body.tags) ? (body.tags as string[]) : [])
    let assetUrl = url
    let uploadId: string | null = null
    let supabaseStoragePath =
      typeof body.supabaseStoragePath === "string" && body.supabaseStoragePath.length > 0
        ? body.supabaseStoragePath
        : inferStoragePathFromUrl(url)

    const siteOrigin = request.nextUrl.origin
    const storageClient = createServiceRoleClient() ?? supabase

    if (typeof body.uploadId === "string" && body.uploadId.trim().length > 0) {
      const { data: uploadRow, error: uploadError } = await supabase
        .from("uploads")
        .select("id, bucket, storage_path")
        .eq("id", body.uploadId.trim())
        .eq("user_id", user.id)
        .maybeSingle()

      if (uploadError || !uploadRow) {
        return NextResponse.json({ error: "Referenced upload not found" }, { status: 400 })
      }

      uploadId = uploadRow.id as string
      supabaseStoragePath = uploadRow.storage_path as string
      assetUrl = await resolveStoredObjectUrl(
        storageClient,
        uploadRow.bucket as string,
        uploadRow.storage_path as string,
      )
    }

    const thumbnailUrl =
      typeof body.thumbnailUrl === "string" && body.thumbnailUrl.trim().length > 0
        ? body.thumbnailUrl.trim()
        : null

    const privateVoiceId = parseOptionalPrivateVoiceId(body.privateVoiceId)
    if (body.privateVoiceId !== undefined && privateVoiceId === undefined) {
      return NextResponse.json({ error: "Invalid private voice id" }, { status: 400 })
    }

    const hasVoiceFields =
      body.voiceId !== undefined ||
      body.voiceProvider !== undefined ||
      body.privateVoiceId !== undefined

    let voiceAttachment:
      | {
          privateVoiceId: string | null
          voiceId: string | null
          voiceProvider: string | null
        }
      | null = null

    if (hasVoiceFields) {
      const resolved = await resolveVoiceAttachmentUpdate(supabase, user.id, {
        voiceId:
          body.voiceId !== undefined
            ? body.voiceId
            : privateVoiceId
              ? `private:${privateVoiceId}`
              : null,
        voiceProvider: body.voiceProvider ?? (privateVoiceId ? "qwen" : null),
        privateVoiceId: privateVoiceId ?? null,
      })
      if (!resolved.ok) {
        return NextResponse.json({ error: resolved.error }, { status: 400 })
      }
      voiceAttachment = resolved
      if (voiceAttachment.privateVoiceId && !body.voiceProvider) {
        const { data: owned } = await supabase
          .from("private_audio_voices")
          .select("provider")
          .eq("id", voiceAttachment.privateVoiceId)
          .eq("user_id", user.id)
          .maybeSingle()
        if (owned?.provider === "qwen" || owned?.provider === "google") {
          voiceAttachment = {
            ...voiceAttachment,
            voiceProvider: owned.provider,
          }
        }
      }
    }

    const insertData: Record<string, unknown> = {
      user_id: user.id,
      title,
      description: typeof body.description === "string" ? body.description.trim() || null : null,
      asset_type: assetType,
      category,
      visibility: "private",
      tags,
      asset_url: assetUrl,
      thumbnail_url: thumbnailUrl,
      upload_id: uploadId,
      supabase_storage_path: supabaseStoragePath,
      source_node_type: typeof body.sourceNodeType === "string" ? body.sourceNodeType : null,
      source_generation_id: typeof body.sourceGenerationId === "string" ? body.sourceGenerationId : null,
      metadata: typeof body.metadata === "object" && body.metadata !== null ? body.metadata : {},
    }

    if (voiceAttachment) {
      insertData.private_voice_id = voiceAttachment.privateVoiceId
      insertData.voice_id = voiceAttachment.voiceId
      insertData.voice_provider = voiceAttachment.voiceProvider
    }

    const { data, error } = await supabase
      .from("assets")
      .insert(insertData)
      .select("*")
      .single()

    if (error || !data) {
      console.error("[assets] POST failed:", error)
      return NextResponse.json({ error: "Failed to create asset", message: error?.message }, { status: 500 })
    }

    return NextResponse.json({
      asset: await mapAssetRowWithFreshUrl(storageClient, data as Record<string, unknown>, {
        siteOrigin,
      }),
    })
  } catch (error) {
    console.error("[assets] POST exception:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
