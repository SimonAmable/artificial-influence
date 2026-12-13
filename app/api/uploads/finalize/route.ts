import { NextRequest, NextResponse } from "next/server"
import { getAuthenticatedRequestContext } from "@/lib/server/request-auth"
import type { FinalizeUploadRequest } from "@/lib/uploads/shared"
import { finalizeUploadedObject } from "@/lib/uploads/server"

export async function POST(request: NextRequest) {
  try {
    const { supabase, user, error: authError } = await getAuthenticatedRequestContext(request, ["assets:write"])

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = (await request.json()) as FinalizeUploadRequest

    if (
      !body?.contentHash ||
      !body?.storagePath ||
      !body?.fileName ||
      !body?.mimeType ||
      typeof body?.sizeBytes !== "number"
    ) {
      return NextResponse.json({ error: "Missing upload finalization fields" }, { status: 400 })
    }

    const upload = await finalizeUploadedObject(body, { supabase, userId: user.id })
    return NextResponse.json({ upload })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to finalize upload"
    const status =
      message === "Unauthorized"
        ? 401
        : message === "Terms acceptance required"
          ? 403
          : 500
    return NextResponse.json({ error: message }, { status })
  }
}
