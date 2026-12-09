import { createHmac } from "node:crypto"
import type { SupabaseClient } from "@supabase/supabase-js"

import type { FanvueUserProfile } from "@/lib/fanvue/profile"

const LOGIN_ACCOUNTS = "fanvue_sign_in_accounts"

export function isFanvueUserId(value: string | undefined): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
}

export async function getBoundAccount(service: SupabaseClient, fanvueUserId: string): Promise<string | null> {
  const { data, error } = await service.from(LOGIN_ACCOUNTS).select("user_id").eq("fanvue_user_id", fanvueUserId).maybeSingle()
  if (error) throw new Error("Could not look up the Fanvue sign-in account.")
  return data?.user_id ?? null
}

export async function bindFanvueSignInAccount(service: SupabaseClient, fanvueUserId: string, userId: string) {
  const { error } = await service.from(LOGIN_ACCOUNTS).upsert(
    { fanvue_user_id: fanvueUserId, user_id: userId },
    { onConflict: "fanvue_user_id", ignoreDuplicates: true },
  )
  if (error) throw new Error("Could not save the Fanvue sign-in account.")
  return await getBoundAccount(service, fanvueUserId) === userId
}

async function createFanvueSignInAccount(service: SupabaseClient, fanvueUserId: string, profile: FanvueUserProfile) {
  const secret = process.env.FANVUE_OAUTH_CLIENT_SECRET?.trim()
  if (!secret) throw new Error("Fanvue sign-in is not configured.")

  // This internal address is only for Auth's session exchange. No mail is sent to it.
  const alias = createHmac("sha256", secret).update(`presence-sign-in:${fanvueUserId}`).digest("hex").slice(0, 40)
  const email = `fanvue-${alias}@auth.artificialinfluence.tech`
  const { data, error } = await service.auth.admin.createUser({
    email,
    email_confirm: true,
    app_metadata: { fanvue_user_id: fanvueUserId },
    user_metadata: { full_name: profile.displayName || profile.handle || "Fanvue creator" },
  })

  if (data.user && !error) return data.user.id
  if (error?.code !== "email_exists") throw new Error("Could not create the Presence Studio account.")

  // Recover if another request created Auth's user before the binding was saved.
  const existing = await service.auth.admin.generateLink({ type: "magiclink", email })
  if (existing.error || existing.data.user.app_metadata.fanvue_user_id !== fanvueUserId) {
    throw new Error("Could not recover the Fanvue sign-in account.")
  }
  return existing.data.user.id
}

export async function signInWithFanvueProfile(
  service: SupabaseClient,
  supabase: SupabaseClient,
  fanvueUserId: string,
  profile: FanvueUserProfile,
): Promise<void> {
  let userId = await getBoundAccount(service, fanvueUserId)
  if (!userId) {
    const createdId = await createFanvueSignInAccount(service, fanvueUserId, profile)
    if (!await bindFanvueSignInAccount(service, fanvueUserId, createdId)) {
      throw new Error("The Fanvue sign-in account changed. Try signing in again.")
    }
    userId = createdId
  }

  const { data: { user }, error: userError } = await service.auth.admin.getUserById(userId)
  if (userError || !user?.email || !user.email_confirmed_at) {
    throw new Error("The Presence Studio sign-in account is unavailable.")
  }

  const { data, error } = await service.auth.admin.generateLink({ type: "magiclink", email: user.email })
  if (error || data.user.id !== userId || !data.properties.hashed_token) {
    throw new Error("Could not open the Presence Studio session.")
  }

  const { error: verifyError } = await supabase.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: "email" })
  if (verifyError) throw new Error("Could not open the Presence Studio session.")
}
