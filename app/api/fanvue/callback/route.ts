import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { encryptAutopostToken } from "@/lib/autopost/crypto"
import { resolveFanvueOAuthRedirectUri } from "@/lib/fanvue/config"
import { exchangeFanvueCodeForToken } from "@/lib/fanvue/oauth"
import { clearFanvueOAuthAttempt, FANVUE_OAUTH_COOKIE, readFanvueOAuthAttempt } from "@/lib/fanvue/oauth-state"
import { fetchFanvueUserProfile } from "@/lib/fanvue/profile"
import { bindFanvueSignInAccount, isFanvueUserId, signInWithFanvueProfile } from "@/lib/fanvue/sign-in"
import { isSafeMcpOAuthReturnPath, MCP_OAUTH_RETURN_COOKIE } from "@/lib/mcp/oauth-login-state"
import { requirePresenceProductResponse } from "@/lib/product/require-presence"
import { persistSocialAvatarUrl } from "@/lib/social/persist-social-avatar"
import { upsertFanvueSocialConnection } from "@/lib/social-connections"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { createClient } from "@/lib/supabase/server"

function expiresAt(seconds: number | undefined): string | null {
  return typeof seconds === "number" && Number.isFinite(seconds)
    ? new Date(Date.now() + seconds * 1000).toISOString()
    : null
}

export async function GET(request: Request) {
  const blocked = requirePresenceProductResponse()
  if (blocked) return blocked

  const url = new URL(request.url)
  const redirectUri = resolveFanvueOAuthRedirectUri(url)
  const origin = new URL(redirectUri).origin
  const cookieStore = await cookies()
  const attempt = readFanvueOAuthAttempt(cookieStore.get(FANVUE_OAUTH_COOKIE)?.value)

  function finish(path: string, params: Record<string, string> = {}) {
    const destination = new URL(path, origin)
    for (const [key, value] of Object.entries(params)) destination.searchParams.set(key, value)
    return clearFanvueOAuthAttempt(NextResponse.redirect(destination, 302), redirectUri)
  }

  function fail(reason: "failed" | "cancelled" | "retry" | "linked") {
    if (attempt?.kind === "connect") {
      const message = {
        failed: "Fanvue connection failed. Try again or contact support.",
        cancelled: "Fanvue connection cancelled.",
        retry: "This Fanvue connection attempt expired. Start again in Content.",
        linked: "This Fanvue account already signs in to another Presence Studio workspace. Contact support if you need help.",
      }[reason]
      return finish(attempt.returnPath, { provider: "fanvue", error: message })
    }
    return finish("/login", {
      fanvue: reason,
      ...(attempt?.kind === "login" && attempt.returnPath === "/pricing" ? { next: "/pricing" } : {}),
    })
  }

  if (!attempt || url.searchParams.get("state") !== attempt.state) return fail("retry")
  if (url.searchParams.has("error")) return fail("cancelled")
  const code = url.searchParams.get("code")
  if (!code) return fail("retry")

  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (attempt.kind === "connect" && user?.id !== attempt.userId) return fail("retry")
    if (attempt.kind === "login" && user) return finish(attempt.returnPath ?? "/dashboard")

    const service = createServiceRoleClient()
    if (!service) return fail("failed")

    const token = await exchangeFanvueCodeForToken({ code, redirectUri, codeVerifier: attempt.verifier })
    if (!token.access_token) return fail("failed")

    const profile = await fetchFanvueUserProfile(token.access_token)
    if (!isFanvueUserId(profile.uuid)) return fail("failed")
    const fanvueUserId = profile.uuid.toLowerCase()

    if (attempt.kind === "login") {
      await signInWithFanvueProfile(service, supabase, fanvueUserId, profile)
      const mcpReturn = cookieStore.get(MCP_OAUTH_RETURN_COOKIE)?.value
      return finish(isSafeMcpOAuthReturnPath(mcpReturn) ? "/oauth/resume" : attempt.returnPath ?? "/dashboard")
    }

    const scopes = (token.scope ?? "").split(/[\s,]+/).filter(Boolean)
    if (!["read:media", "write:media", "write:post"].every((scope) => scopes.includes(scope))) {
      return finish(attempt.returnPath, { provider: "fanvue", error: "Connect a Fanvue creator account to use vault and publishing tools." })
    }

    if (!await bindFanvueSignInAccount(service, fanvueUserId, attempt.userId)) return fail("linked")

    const persistedAvatar = await persistSocialAvatarUrl({
      userId: attempt.userId,
      provider: "fanvue",
      accountId: fanvueUserId,
      sourceUrl: profile.avatarUrl,
    })
    const avatarUrl = persistedAvatar ?? profile.avatarUrl ?? null
    const refreshToken = token.refresh_token ?? null
    const { error } = await upsertFanvueSocialConnection(supabase, {
      userId: attempt.userId,
      fanvueUuid: fanvueUserId,
      username: profile.handle ?? null,
      displayName: profile.displayName ?? profile.handle ?? null,
      avatarUrl,
      accessTokenEncrypted: encryptAutopostToken(token.access_token),
      accessTokenLast4: token.access_token.slice(-4),
      refreshTokenEncrypted: refreshToken ? encryptAutopostToken(refreshToken) : null,
      refreshTokenLast4: refreshToken ? refreshToken.slice(-4) : null,
      tokenExpiresAt: expiresAt(token.expires_in),
      refreshTokenExpiresAt: expiresAt(token.refresh_expires_in),
      scopes,
      metadata: { profile: { ...profile, avatarUrl } },
    })

    if (error) return fail("failed")
    return finish(attempt.returnPath, { provider: "fanvue", connected: "1" })
  } catch {
    console.error("[fanvue/callback] OAuth could not be completed", { flow: attempt.kind })
    return fail("failed")
  }
}
