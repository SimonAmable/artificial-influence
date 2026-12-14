import { createHash, timingSafeEqual } from "node:crypto"

export const MCP_SCOPES = ["account:read", "models:read", "assets:read", "assets:write", "generations:read", "generations:write", "brands:read", "social:read", "social:write"] as const
export type McpScope = (typeof MCP_SCOPES)[number]
export const DEFAULT_MCP_SCOPES: McpScope[] = ["account:read", "models:read", "assets:read", "generations:read", "generations:write"]
export const SCOPE_LABELS: Record<McpScope, string> = {
  "account:read": "View your account and credit balance",
  "models:read": "Browse models and voices",
  "assets:read": "Find and use your saved characters and media",
  "assets:write": "Upload media, create characters, and save, update or delete library assets",
  "generations:read": "View generation history and results",
  "generations:write": "Create media using your credits",
  "brands:read": "Read your saved brand guidelines",
  "social:read": "View your connected social accounts",
  "social:write": "Prepare social post drafts for your review",
}

export function normalizeScopes(raw?: string | null): McpScope[] {
  if (!raw?.trim()) return [...DEFAULT_MCP_SCOPES]
  const values = [...new Set(raw.trim().split(/\s+/))]
  if (values.some(value => !(MCP_SCOPES as readonly string[]).includes(value))) throw new Error("invalid_scope")
  return values as McpScope[]
}

export function validPkceChallenge(challenge: string | null, method: string | null) {
  return method === "S256" && typeof challenge === "string" && /^[A-Za-z0-9_-]{43}$/.test(challenge)
}

export function verifyPkce(verifier: string, challenge: string | null, method: string | null) {
  if (!validPkceChallenge(challenge, method) || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false
  const actual = Buffer.from(createHash("sha256").update(verifier).digest("base64url"))
  const expected = Buffer.from(challenge!)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function validRedirectUri(value: string, applicationType = "web") {
  try {
    const url = new URL(value)
    if (url.hash || url.username || url.password) return false
    if (url.protocol === "https:") return true
    if (applicationType !== "native") return false
    if (url.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    return /^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/i.test(url.protocol)
  } catch { return false }
}

function loopbackWithoutPort(value: string) {
  // Preserve the registered host, path and query exactly. Only the port can
  // change for a native client listening on a temporary loopback port.
  if (!validRedirectUri(value, "native")) return null
  const match = /^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d+)?(\/[^#]*)$/.exec(value)
  return match ? match[1] + match[2] : null
}

export function matchesRegisteredRedirect(registered: string, requested: string) {
  if (registered === requested) return true
  const loopback = loopbackWithoutPort(registered)
  return loopback !== null && loopback === loopbackWithoutPort(requested)
}

export function requireResource(resource: string | null, expected: string) {
  if (resource !== expected) throw new Error("invalid_target")
  return expected
}
