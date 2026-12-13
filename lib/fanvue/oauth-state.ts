import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"

import { resolveFanvueOAuthRedirectUri } from "@/lib/fanvue/config"
import { buildFanvueAuthorizeUrl, generateFanvuePkcePair } from "@/lib/fanvue/oauth"
import { parseSocialOAuthReturnPath } from "@/lib/social/oauth-return"

export const FANVUE_OAUTH_COOKIE = "fanvue_oauth_attempt"
const MAX_AGE = 10 * 60
const cookieOptions = { httpOnly: true, sameSite: "lax", path: "/" } as const

export function getFanvueSignInReturnPath(value: unknown): "/dashboard" | "/pricing" {
  return value === "/pricing" ? value : "/dashboard"
}

type FanvueOAuthFlow =
  | { kind: "login"; returnPath?: ReturnType<typeof getFanvueSignInReturnPath> }
  | { kind: "connect"; userId: string; returnPath: NonNullable<ReturnType<typeof parseSocialOAuthReturnPath>> }

type FanvueOAuthAttempt = FanvueOAuthFlow & { state: string; verifier: string; expiresAt: number }

function signatureFor(body: string): Buffer | null {
  const secret = process.env.FANVUE_OAUTH_CLIENT_SECRET?.trim()
  return secret ? createHmac("sha256", secret).update(body).digest() : null
}

function setAttemptCookie(response: NextResponse, value: string, maxAge: number, secure: boolean) {
  response.cookies.set(FANVUE_OAUTH_COOKIE, value, { ...cookieOptions, secure, maxAge })
}

export function beginFanvueOAuth(requestUrl: URL, flow: FanvueOAuthFlow): NextResponse | null {
  const clientId = process.env.FANVUE_OAUTH_CLIENT_ID?.trim()
  if (!clientId) return null

  const redirectUri = resolveFanvueOAuthRedirectUri(requestUrl)
  const { verifier, challenge } = generateFanvuePkcePair()
  const state = randomBytes(32).toString("base64url")
  const attempt: FanvueOAuthAttempt = { ...flow, state, verifier, expiresAt: Date.now() + MAX_AGE * 1000 }
  const body = Buffer.from(JSON.stringify(attempt)).toString("base64url")
  const signature = signatureFor(body)
  if (!signature) return null

  const response = NextResponse.redirect(buildFanvueAuthorizeUrl({
    clientId,
    redirectUri,
    state,
    codeChallenge: challenge,
    signInOnly: flow.kind === "login",
  }), 302)
  setAttemptCookie(response, `${body}.${signature.toString("base64url")}`, MAX_AGE, redirectUri.startsWith("https:"))
  response.headers.set("Cache-Control", "no-store")
  return response
}

export function readFanvueOAuthAttempt(cookie: string | undefined): FanvueOAuthAttempt | null {
  const [body, signature, extra] = cookie?.split(".") ?? []
  if (!body || !signature || extra !== undefined) return null

  const expected = signatureFor(body)
  const actual = Buffer.from(signature, "base64url")
  if (!expected || actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null

  try {
    const attempt = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as FanvueOAuthAttempt
    if (typeof attempt.state !== "string" || typeof attempt.verifier !== "string") return null
    if (typeof attempt.expiresAt !== "number" || attempt.expiresAt <= Date.now()) return null
    if (attempt.kind === "login") return { ...attempt, returnPath: getFanvueSignInReturnPath(attempt.returnPath) }
    if (attempt.kind === "connect" && typeof attempt.userId === "string" && parseSocialOAuthReturnPath(attempt.returnPath)) return attempt
  } catch {
    return null
  }
  return null
}

export function clearFanvueOAuthAttempt(response: NextResponse, redirectUri: string): NextResponse {
  setAttemptCookie(response, "", 0, redirectUri.startsWith("https:"))
  response.headers.set("Cache-Control", "no-store")
  return response
}
