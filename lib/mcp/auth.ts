import "server-only"

import { createHash, randomBytes, timingSafeEqual } from "crypto"
import type { User } from "@supabase/supabase-js"

import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { getUserBanError } from "@/lib/server/require-active-user"

export const MCP_ACCESS_TOKEN_PREFIX = "unican_mcp_"
export const MCP_REFRESH_TOKEN_PREFIX = "unican_mcp_refresh_"

import { downloadMcpMedia } from "./safe-download"
import { matchesRegisteredRedirect, validRedirectUri } from "./oauth-policy"
import { MCP_SCOPES, type McpScope } from "./oauth-policy"
export { MCP_SCOPES, normalizeScopes, verifyPkce } from "./oauth-policy"
export type { McpScope } from "./oauth-policy"

export type McpAuthContext = {
  tokenId: string
  rawToken: string
  clientId: string
  scopes: McpScope[]
  user: Pick<User, "id" | "email">
}

export class McpAuthError extends Error {
  status: number
  requiredScopes: McpScope[]

  constructor(message: string, status = 401, requiredScopes: McpScope[] = []) {
    super(message)
    this.name = "McpAuthError"
    this.status = status
    this.requiredScopes = requiredScopes
  }
}

export function getMcpBaseUrl(requestUrl: URL) {
  return process.env.MCP_BASE_URL?.replace(/\/$/, "") || requestUrl.origin
}

export function getMcpConnectBaseUrl(fallbackSiteUrl: string) {
  return getMcpBaseUrl(new URL(fallbackSiteUrl.replace(/\/$/, "") || "http://localhost"))
}

export function getMcpEndpointUrl(requestUrl: URL) {
  return `${getMcpBaseUrl(requestUrl)}/mcp`
}

export function hashToken(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

export function randomToken(prefix: string) {
  return `${prefix}${randomBytes(32).toString("base64url")}`
}

export function hasScopes(auth: McpAuthContext, requiredScopes: McpScope[]) {
  const granted = new Set(auth.scopes)
  return requiredScopes.every((scope) => granted.has(scope))
}

export async function requireMcpAuth(
  headers: Headers,
  requiredScopes: McpScope[] = [],
  expectedResource?: string,
): Promise<McpAuthContext> {
  const authorization = headers.get("authorization") || ""
  const match = authorization.match(/^Bearer\s+(.+)$/i)
  const rawToken = match?.[1]?.trim()

  if (!rawToken || !rawToken.startsWith(MCP_ACCESS_TOKEN_PREFIX)) {
    throw new McpAuthError("Missing MCP bearer token")
  }

  const supabase = createServiceRoleClient()
  if (!supabase) {
    throw new McpAuthError("MCP auth is not configured", 500)
  }

  const tokenHash = hashToken(rawToken)
  const { data: tokenRow, error } = await supabase
    .from("mcp_oauth_tokens")
    .select("id, client_id, user_id, scopes, expires_at, revoked_at, resource")
    .eq("access_token_hash", tokenHash)
    .maybeSingle()

  if (error || !tokenRow) {
    throw new McpAuthError("Invalid MCP bearer token")
  }

  const canonicalResource = expectedResource || (process.env.MCP_BASE_URL ? `${process.env.MCP_BASE_URL.replace(/\/$/, "")}/mcp` : null)
  if (!tokenRow.resource || (canonicalResource && tokenRow.resource !== canonicalResource)) throw new McpAuthError("Reconnect UniCan to renew this connection")

  if (tokenRow.revoked_at) {
    throw new McpAuthError("MCP bearer token has been revoked")
  }

  if (!Number.isFinite(Date.parse(String(tokenRow.expires_at))) || Date.parse(String(tokenRow.expires_at)) <= Date.now()) {
    throw new McpAuthError("MCP bearer token has expired")
  }

  const scopes = Array.isArray(tokenRow.scopes)
    ? tokenRow.scopes.filter((scope): scope is McpScope =>
        (MCP_SCOPES as readonly string[]).includes(String(scope)),
      )
    : []

  const auth: McpAuthContext = {
    tokenId: String(tokenRow.id),
    rawToken,
    clientId: String(tokenRow.client_id),
    scopes,
    user: { id: String(tokenRow.user_id), email: undefined },
  }

  if (!hasScopes(auth, requiredScopes)) {
    throw new McpAuthError("MCP bearer token does not include the required scope", 403, requiredScopes)
  }

  const { data: userResult } = await supabase.auth.admin.getUserById(auth.user.id)
  if (!userResult.user) throw new McpAuthError("This account is no longer available")
  auth.user.email = userResult.user.email

  const banError = await getUserBanError(supabase, auth.user.id)
  if (banError) {
    throw new McpAuthError(banError.message, 403)
  }

  await supabase
    .from("mcp_oauth_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", auth.tokenId)

  return auth
}

export async function validateClientRedirect(clientId: string, redirectUri: string) {
  const client = await getMcpClient(clientId)

  if (!client) return null
  const redirectUris = Array.isArray(client.redirect_uris) ? client.redirect_uris : []
  if (!redirectUris.some(registered => matchesRegisteredRedirect(registered, redirectUri))) return null
  return client
}

export async function getMcpClient(clientId: string) {
  if (clientId.startsWith("https://")) {
    try {
      const url = new URL(clientId)
      if (url.pathname === "/" || url.hash || url.username || url.password) return null
      const metadata = JSON.parse((await downloadMcpMedia(clientId, 32_768, 3)).toString("utf8"))
      const redirects = metadata.redirect_uris
      // Claude Code publishes native loopback callbacks without application_type.
      const applicationType = metadata.application_type ??
        (clientId === "https://claude.ai/oauth/claude-code-client-metadata" ? "native" : "web")
      if (metadata.client_id !== clientId || (metadata.token_endpoint_auth_method && metadata.token_endpoint_auth_method !== "none") || typeof metadata.client_name !== "string" || !Array.isArray(redirects) || !redirects.length || redirects.length > 10 || redirects.some(uri => typeof uri !== "string" || !validRedirectUri(uri, applicationType))) return null
      return { client_id: clientId, client_name: metadata.client_name.slice(0, 120), redirect_uris: redirects as string[], token_endpoint_auth_method: "none", client_secret_hash: null }
    } catch { return null }
  }
  const supabase = createServiceRoleClient()
  if (!supabase) return null

  const { data: client } = await supabase
    .from("mcp_oauth_clients")
    .select("client_id, client_name, redirect_uris, token_endpoint_auth_method, client_secret_hash")
    .eq("client_id", clientId)
    .maybeSingle()

  return client || null
}

export function verifyClientSecret(rawSecret: string, expectedHash: string | null) {
  if (!expectedHash) return false
  const actual = Buffer.from(hashToken(rawSecret), "hex")
  const expected = Buffer.from(expectedHash, "hex")
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function bearerChallenge(requestUrl: URL, requiredScopes: McpScope[] = []) {
  const metadataUrl = `${getMcpBaseUrl(requestUrl)}/.well-known/oauth-protected-resource`
  return `Bearer resource_metadata="${metadataUrl}"${requiredScopes.length ? `, error="insufficient_scope", scope="${requiredScopes.join(" ")}"` : ""}`
}
