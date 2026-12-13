import { NextResponse } from "next/server"
import { getMcpClient, getMcpEndpointUrl, hashToken, MCP_ACCESS_TOKEN_PREFIX, MCP_REFRESH_TOKEN_PREFIX, randomToken, verifyClientSecret } from "@/lib/mcp/auth"
import { requireResource } from "@/lib/mcp/oauth-policy"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

export const runtime = "nodejs"
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store", pragma: "no-cache" } })

export async function POST(request: Request) {
  try {
    const text = await request.text()
    if (text.length > 16_384) return reply({ error: "invalid_request" }, 400)
    const params = request.headers.get("content-type")?.includes("application/json") ? new URLSearchParams(Object.entries(JSON.parse(text)).filter((entry): entry is [string, string] => typeof entry[1] === "string")) : new URLSearchParams(text)
    const grant = params.get("grant_type")
    if (grant !== "authorization_code" && grant !== "refresh_token") return reply({ error: "unsupported_grant_type" }, 400)
    const clientId = params.get("client_id") || ""
    const client = await getMcpClient(clientId)
    if (!client || (client.token_endpoint_auth_method === "client_secret_post" && !verifyClientSecret(params.get("client_secret") || "", client.client_secret_hash))) return reply({ error: "invalid_client" }, 401)
    const resource = requireResource(params.get("resource"), getMcpEndpointUrl(new URL(request.url)))
    const admin = createServiceRoleClient()
    if (!admin) return reply({ error: "server_error" }, 503)
    const accessToken = randomToken(MCP_ACCESS_TOKEN_PREFIX)
    const refreshToken = randomToken(MCP_REFRESH_TOKEN_PREFIX)
    const { data, error } = await admin.rpc("mcp_exchange_token", {
      p_grant: grant, p_client_id: clientId, p_credential_hash: hashToken(params.get(grant === "authorization_code" ? "code" : "refresh_token") || ""),
      p_redirect_uri: params.get("redirect_uri"), p_verifier: params.get("code_verifier"), p_resource: resource,
      p_access_hash: hashToken(accessToken), p_refresh_hash: hashToken(refreshToken), p_scope: params.get("scope"),
    })
    if (error) { console.error("[mcp-oauth] Token exchange failed", error.code); return reply({ error: "server_error" }, 503) }
    if (!data || data.error) return reply({ error: data?.error || "invalid_grant" }, 400)
    return reply({ access_token: accessToken, token_type: "Bearer", expires_in: 3600, refresh_token: refreshToken, scope: data.scopes.join(" ") })
  } catch (error) { return reply({ error: error instanceof Error && error.message === "invalid_target" ? "invalid_target" : "invalid_request" }, 400) }
}
