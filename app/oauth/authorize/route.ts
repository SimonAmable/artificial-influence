import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { getMcpBaseUrl, getMcpEndpointUrl, hashToken, normalizeScopes, randomToken, validateClientRedirect } from "@/lib/mcp/auth"
import { validPkceChallenge, requireResource, SCOPE_LABELS } from "@/lib/mcp/oauth-policy"
import { MCP_OAUTH_RETURN_COOKIE } from "@/lib/mcp/oauth-login-state"
import { createClient } from "@/lib/supabase/server"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { requireSessionUser } from "@/lib/server/require-active-user"

export const runtime = "nodejs"
const CONSENT_COOKIE = "mcp_consent"
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!)
export async function GET(request: Request) { return authorize(request) }
export async function POST(request: Request) { return authorize(request) }

async function authorize(request: Request) {
  const url = new URL(request.url)
  const isPost = request.method === "POST"
  if (isPost && request.headers.get("origin") !== url.origin) return NextResponse.json({ error: "invalid_request" }, { status: 403 })
  const form = isPost ? await request.formData() : null
  const params = isPost ? new URLSearchParams(String(form?.get("request") || "")) : url.searchParams
  const clientId = params.get("client_id") || ""
  const redirectUri = params.get("redirect_uri") || ""
  const client = await validateClientRedirect(clientId, redirectUri)
  if (!client) return NextResponse.json({ error: "invalid_client", error_description: "Start the connection again from your assistant." }, { status: 400 })
  const fail = (error: string) => {
    const target = new URL(redirectUri)
    target.searchParams.set("error", error)
    target.searchParams.set("iss", getMcpBaseUrl(url))
    if (params.has("state")) target.searchParams.set("state", params.get("state")!)
    return NextResponse.redirect(target, 303)
  }
  if (params.get("response_type") !== "code") return fail("unsupported_response_type")
  if (!validPkceChallenge(params.get("code_challenge"), params.get("code_challenge_method"))) return fail("invalid_request")
  let scopes
  try { scopes = normalizeScopes(params.get("scope")); requireResource(params.get("resource"), getMcpEndpointUrl(url)) }
  catch (error) { return fail(error instanceof Error ? error.message : "invalid_request") }
  const { user, error: userError } = await requireSessionUser(await createClient())
  if (!user) {
    if (userError?.message.includes("suspended")) return fail("access_denied")
    if (isPost) return fail("login_required")
    const login = new URL("/login", url.origin)
    login.searchParams.set("next", "/oauth/resume")
    const response = NextResponse.redirect(login, 302)
    response.cookies.set(MCP_OAUTH_RETURN_COOKIE, `/oauth/authorize?${params}`, { path: "/", maxAge: 600, sameSite: "lax", secure: url.protocol === "https:", httpOnly: true })
    return response
  }
  if (!isPost) {
    const nonce = randomToken("consent_")
    const expires = String(Date.now() + 600_000)
    const digest = hashToken(JSON.stringify([params.toString(), user.id, nonce, expires]))
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect UniCan</title><style>:root{color-scheme:light dark;font-family:system-ui;--background:Canvas;--foreground:CanvasText;--border:GrayText}body{margin:0;background:var(--background);color:var(--foreground)}main{max-width:32rem;margin:8vh auto;padding:2rem}h1{font-size:1.8rem}li{margin:.8rem 0}form{display:flex;gap:1rem;margin-top:2rem}button{font:inherit;padding:.8rem 1.2rem;border:1px solid var(--border);border-radius:.7rem;background:var(--background);color:var(--foreground);cursor:pointer}small{overflow-wrap:anywhere}</style></head><body><main><h1>Connect ${escape(String(client.client_name || "your assistant"))} to UniCan</h1><p>Continue as <strong>${escape(user.email || user.id)}</strong>.</p><p>This connection can:</p><ul>${scopes.map(scope => `<li>${escape(SCOPE_LABELS[scope])}</li>`).join("")}</ul><p>You can disconnect it from your assistant at any time.</p><small>Return to ${escape(new URL(redirectUri).host || redirectUri)}</small><form method="post"><input type="hidden" name="request" value="${escape(params.toString())}"><input type="hidden" name="nonce" value="${nonce}"><input type="hidden" name="expires" value="${expires}"><button name="decision" value="allow">Connect</button><button name="decision" value="deny">Cancel</button></form></main></body></html>`
    const callback = new URL(redirectUri)
    const callbackSource = callback.origin === "null" ? callback.protocol : callback.origin
    const response = new NextResponse(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${callbackSource}; frame-ancestors 'none'; base-uri 'none'`,
        // A cross-site callback gets no referrer. A same-origin browser form
        // submission keeps its Origin header for the consent check above.
        "referrer-policy": "same-origin",
      },
    })
    response.cookies.set(CONSENT_COOKIE, digest, { path: "/oauth/authorize", maxAge: 600, sameSite: "strict", secure: url.protocol === "https:", httpOnly: true })
    return response
  }
  const expires = String(form?.get("expires") || "")
  const digest = hashToken(JSON.stringify([params.toString(), user.id, String(form?.get("nonce") || ""), expires]))
  if (!Number.isFinite(Number(expires)) || Number(expires) < Date.now() || (await cookies()).get(CONSENT_COOKIE)?.value !== digest) return fail("invalid_request")
  if (form?.get("decision") !== "allow") return fail("access_denied")
  const admin = createServiceRoleClient()
  if (!admin) return fail("server_error")
  const code = randomToken("unican_mcp_code_")
  const { error } = await admin.from("mcp_oauth_codes").insert({ code_hash: hashToken(code), client_id: clientId, user_id: user.id, redirect_uri: redirectUri, scopes, code_challenge: params.get("code_challenge"), code_challenge_method: "S256", resource: getMcpEndpointUrl(url), expires_at: new Date(Date.now() + 300_000).toISOString() })
  if (error) return fail("server_error")
  const target = new URL(redirectUri)
  target.searchParams.set("code", code)
  target.searchParams.set("iss", getMcpBaseUrl(url))
  if (params.has("state")) target.searchParams.set("state", params.get("state")!)
  const response = NextResponse.redirect(target, 303)
  response.headers.set("cache-control", "no-store")
  response.cookies.set(CONSENT_COOKIE, "", { path: "/oauth/authorize", maxAge: 0 })
  response.cookies.set(MCP_OAUTH_RETURN_COOKIE, "", { path: "/", maxAge: 0 })
  return response
}
