export const FANVUE_AUTH_BASE_URL = process.env.FANVUE_AUTH_BASE_URL?.trim() || "https://auth.fanvue.com"
export const FANVUE_API_BASE_URL = process.env.FANVUE_API_BASE_URL?.trim() || "https://api.fanvue.com"
export const FANVUE_API_VERSION = process.env.FANVUE_API_VERSION?.trim() || "2025-06-26"

export const FANVUE_PRODUCTION_ORIGIN = "https://www.artificialinfluence.tech"
export const FANVUE_PRODUCTION_REDIRECT_URI = `${FANVUE_PRODUCTION_ORIGIN}/api/fanvue/callback`

export const FANVUE_APP_SCOPES = [
  "read:self",
  "read:media",
  "write:media",
  "write:post",
] as const

export const FANVUE_SIGN_IN_SCOPES = "openid read:self"
export const FANVUE_OAUTH_SCOPES = ["openid", "offline_access", "offline", ...FANVUE_APP_SCOPES].join(" ")

function readConfiguredFanvueRedirectUri(): string | undefined {
  const configured =
    process.env.FANVUE_OAUTH_REDIRECT_URI?.trim() ||
    process.env.FANVUE_OAUTH_REDIRECT_URL?.trim()

  if (configured) {
    return configured
  }

  const localPresenceEnabled = process.env.PRESENCE_LOCAL_DEV?.trim() === "1"
  if (localPresenceEnabled) {
    return "https://presence.localhost/api/fanvue/callback"
  }

  return undefined
}

export function resolveFanvueOAuthRedirectUri(requestUrl: URL): string {
  if (process.env.VERCEL_ENV === "production") return FANVUE_PRODUCTION_REDIRECT_URI
  const configured = readConfiguredFanvueRedirectUri()
  if (configured) {
    return configured
  }
  return `${requestUrl.origin}/api/fanvue/callback`
}

export function resolveFanvueOAuthOrigin(requestUrl: URL): string {
  return new URL(resolveFanvueOAuthRedirectUri(requestUrl)).origin
}
