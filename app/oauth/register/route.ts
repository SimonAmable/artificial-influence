import { NextResponse } from "next/server"

import { validRedirectUri } from "@/lib/mcp/oauth-policy"

import { hashToken, randomToken } from "@/lib/mcp/auth"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

export const runtime = "nodejs"

export async function POST(request: Request) {
  try {
    const supabase = createServiceRoleClient()
    if (!supabase) {
      return NextResponse.json({ error: "MCP OAuth is not configured" }, { status: 500 })
    }

    const text = await request.text()
    if (text.length > 16_384) return NextResponse.json({ error: "invalid_client_metadata" }, { status: 400 })
    const body = JSON.parse(text)
    if (!body || typeof body !== "object" || Array.isArray(body) || (body.token_endpoint_auth_method && !["none", "client_secret_post"].includes(body.token_endpoint_auth_method)) || (body.application_type && !["native", "web"].includes(body.application_type))) return NextResponse.json({ error: "invalid_client_metadata" }, { status: 400 })
    const applicationType = body.application_type === "native" ? "native" : "web"
    const redirectUris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.filter((uri: unknown): uri is string => typeof uri === "string")
      : []

    if (redirectUris.length === 0 || redirectUris.length > 10 || redirectUris.some((uri: string) => !validRedirectUri(uri, applicationType))) {
      return NextResponse.json({ error: "invalid_redirect_uri" }, { status: 400 })
    }

    const tokenEndpointAuthMethod =
      body.token_endpoint_auth_method === "client_secret_post" ? "client_secret_post" : "none"
    const clientId = randomToken("unican_mcp_client_")
    const clientSecret =
      tokenEndpointAuthMethod === "client_secret_post"
        ? randomToken("unican_mcp_client_secret_")
        : null

    const { error } = await supabase.from("mcp_oauth_clients").insert({
      client_id: clientId,
      client_secret_hash: clientSecret ? hashToken(clientSecret) : null,
      client_name: typeof body.client_name === "string" ? body.client_name.slice(0, 120) : "MCP Client",
      redirect_uris: redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: tokenEndpointAuthMethod,
    })

    if (error) {
      return NextResponse.json({ error: "server_error" }, { status: 500 })
    }

    return NextResponse.json(
      {
        client_id: clientId,
        client_secret: clientSecret || undefined,
        application_type: applicationType,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        redirect_uris: redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: tokenEndpointAuthMethod,
      },
      { status: 201 },
    )
  } catch {
    return NextResponse.json(
      { error: "invalid_client_metadata" },
      { status: 400 },
    )
  }
}
