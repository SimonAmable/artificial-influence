import type { SupabaseClient } from "@supabase/supabase-js"

import { decryptAutopostToken, encryptAutopostToken } from "@/lib/autopost/crypto"
import { refreshFanvueAccessToken } from "@/lib/fanvue/oauth"

const REFRESH_SKEW_MS = 10 * 60 * 1000
const REFRESH_LEASE_MS = 20_000
const MAX_REFRESH_WAIT_MS = 9_000

type FanvueConnectionRow = {
  id: string
  user_id: string
  provider_account_id: string
  access_token_encrypted: string
  refresh_token_encrypted: string | null
  token_expires_at: string | null
  refresh_token_expires_at: string | null
  fanvue_refresh_lease_until: string | null
  scopes: string[] | null
  status: string
  metadata: unknown
}

export type ValidFanvueToken = {
  accessToken: string
  connection: FanvueConnectionRow
  scopes: string[]
}

function expiresSoon(value: string | null): boolean {
  if (!value) return true
  const time = new Date(value).getTime()
  return !Number.isFinite(time) || time <= Date.now() + REFRESH_SKEW_MS
}

function addSeconds(seconds: number | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) {
    return null
  }
  return new Date(Date.now() + seconds * 1000).toISOString()
}

function parseScopes(scope: string | undefined, fallback: string[] | null): string[] {
  const parsed = (scope ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  return parsed.length > 0 ? parsed : fallback ?? []
}

export async function getValidFanvueAccessToken(
  supabase: SupabaseClient,
  params: {
    connectionId: string
    userId: string
  }
): Promise<ValidFanvueToken> {
  const deadline = Date.now() + MAX_REFRESH_WAIT_MS

  while (Date.now() <= deadline) {
    const { data: connection, error } = await supabase
      .from("social_connections")
      .select("id, user_id, provider_account_id, access_token_encrypted, refresh_token_encrypted, token_expires_at, refresh_token_expires_at, fanvue_refresh_lease_until, scopes, status, metadata")
      .eq("id", params.connectionId)
      .eq("user_id", params.userId)
      .eq("provider", "fanvue")
      .maybeSingle()

    if (error || !connection?.access_token_encrypted) throw new Error("Fanvue connection not found.")

    const row = connection as FanvueConnectionRow
    if (row.status !== "connected") throw new Error("Reconnect Fanvue before publishing.")

    const currentToken = () => ({
      accessToken: decryptAutopostToken(row.access_token_encrypted),
      connection: row,
      scopes: row.scopes ?? [],
    })
    if (!expiresSoon(row.token_expires_at)) return currentToken()
    if (!row.refresh_token_encrypted) throw new Error("Fanvue access token expired. Reconnect Fanvue.")

    const now = new Date()
    const lease = new Date(now.getTime() + REFRESH_LEASE_MS).toISOString()
    const updateCurrent = (changes: Record<string, unknown>) => supabase.from("social_connections")
      .update(changes)
      .eq("id", row.id)
      .eq("user_id", row.user_id)
      .eq("status", "connected")
      .eq("access_token_encrypted", row.access_token_encrypted)

    const { data: acquired, error: claimError } = await updateCurrent({ fanvue_refresh_lease_until: lease })
      .or(`fanvue_refresh_lease_until.is.null,fanvue_refresh_lease_until.lte.${now.toISOString()}`)
      .select("id")
      .maybeSingle()

    if (claimError) throw new Error("Could not coordinate the Fanvue token refresh.")
    if (!acquired) {
      if (row.token_expires_at && Date.parse(row.token_expires_at) > now.getTime()) return currentToken()
      await new Promise((resolve) => setTimeout(resolve, 250))
      continue
    }

    const saveClaim = (changes: Record<string, unknown>) => updateCurrent({
      ...changes,
      fanvue_refresh_lease_until: null,
    }).eq("fanvue_refresh_lease_until", lease)

    try {
      const refreshed = await refreshFanvueAccessToken(decryptAutopostToken(row.refresh_token_encrypted))
      const tokenExpiresAt = addSeconds(refreshed.expires_in)
      if (!refreshed.access_token || !refreshed.refresh_token || !tokenExpiresAt) {
        throw new Error("Fanvue token refresh failed. Reconnect Fanvue.")
      }

      const scopes = parseScopes(refreshed.scope, row.scopes)
      const updates = {
        access_token_encrypted: encryptAutopostToken(refreshed.access_token),
        access_token_last4: refreshed.access_token.slice(-4),
        refresh_token_encrypted: encryptAutopostToken(refreshed.refresh_token),
        refresh_token_last4: refreshed.refresh_token.slice(-4),
        token_expires_at: tokenExpiresAt,
        refresh_token_expires_at: addSeconds(refreshed.refresh_expires_in) ?? row.refresh_token_expires_at,
        scopes,
        updated_at: new Date().toISOString(),
      }
      let saved = await saveClaim(updates).select("id").maybeSingle()
      if (saved.error) saved = await saveClaim(updates).select("id").maybeSingle()
      if (saved.error) throw new Error("Could not save the refreshed Fanvue credentials.")
      if (!saved.data) continue

      return { accessToken: refreshed.access_token, connection: row, scopes }
    } catch (refreshError) {
      await saveClaim({})
      throw refreshError
    }
  }

  throw new Error("Fanvue is refreshing the connection. Try again shortly.")
}
