import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import {
  REFERRAL_YEARLY_LIMIT,
  buildInviteUrl,
  maskFriendName,
  type ReferralFriend,
  type ReferralFriendStatus,
  type ReferralOverview,
} from "@/lib/referrals/shared"

/**
 * Records a friend's purchase for the invite program. Never throws: billing must not
 * fail because of a referral problem. Safe to call more than once per purchase.
 */
export async function recordReferralPurchase(
  supabase: SupabaseClient,
  params: { userId: string; purchaseKey: string; purchaseCredits: number }
): Promise<void> {
  if (!params.userId || !params.purchaseKey || !(params.purchaseCredits > 0)) return
  try {
    const { data, error } = await supabase.rpc("record_referral_purchase", {
      p_user_id: params.userId,
      p_purchase_key: params.purchaseKey,
      p_purchase_credits: Math.floor(params.purchaseCredits),
    })
    if (error) {
      console.error("[referrals] record purchase failed:", error.message, params.purchaseKey)
      return
    }
    if (data === "pending" || data === "capped") {
      console.log(`[referrals] ${data} reward for purchase ${params.purchaseKey}`)
    }
  } catch (error) {
    console.error("[referrals] record purchase threw:", error)
  }
}

type ReferralRow = { id: string; referred_user_id: string; created_at: string }
type RewardRow = {
  referral_id: string
  status: Exclude<ReferralFriendStatus, "joined">
  reward_credits: number
  available_at: string
  created_at: string
}
type ProfileRow = { id: string; full_name: string | null; email: string | null }

export async function getReferralOverview(
  supabase: SupabaseClient,
  params: { userId: string; origin: string }
): Promise<ReferralOverview> {
  // Pay out anything whose hold has passed before showing totals.
  const { error: grantError } = await supabase.rpc("grant_due_referral_rewards", {
    p_referrer_id: params.userId,
  })
  if (grantError) console.error("[referrals] grant due failed:", grantError.message)

  const { data: code, error: codeError } = await supabase.rpc("get_or_create_referral_code", {
    p_user_id: params.userId,
  })
  if (codeError || typeof code !== "string") {
    throw new Error(codeError?.message ?? "Could not load invite code")
  }

  const [{ data: referrals }, { data: rewards }] = await Promise.all([
    supabase
      .from("referrals")
      .select("id, referred_user_id, created_at")
      .eq("referrer_id", params.userId)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("referral_rewards")
      .select("referral_id, status, reward_credits, available_at, created_at")
      .eq("referrer_id", params.userId),
  ])

  const referralRows = (referrals ?? []) as ReferralRow[]
  const rewardRows = (rewards ?? []) as RewardRow[]
  const rewardByReferral = new Map(rewardRows.map((reward) => [reward.referral_id, reward]))

  const friendIds = referralRows.map((row) => row.referred_user_id)
  const { data: profiles } = friendIds.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", friendIds)
    : { data: [] as ProfileRow[] }
  const profileById = new Map(((profiles ?? []) as ProfileRow[]).map((profile) => [profile.id, profile]))

  const yearStart = Date.UTC(new Date().getUTCFullYear(), 0, 1)
  const usedThisYear = rewardRows.filter(
    (reward) =>
      (reward.status === "pending" || reward.status === "granted") &&
      new Date(reward.created_at).getTime() >= yearStart
  ).length

  const friends: ReferralFriend[] = referralRows.map((row) => {
    const reward = rewardByReferral.get(row.id)
    const profile = profileById.get(row.referred_user_id)
    return {
      id: row.id,
      name: maskFriendName(profile?.full_name, profile?.email),
      joinedAt: row.created_at,
      status: reward?.status ?? "joined",
      rewardCredits: reward?.reward_credits ?? 0,
      availableAt: reward?.status === "pending" ? reward.available_at : null,
    }
  })

  return {
    code,
    inviteUrl: buildInviteUrl(params.origin, code),
    usedThisYear,
    yearlyLimit: REFERRAL_YEARLY_LIMIT,
    earnedCredits: rewardRows
      .filter((reward) => reward.status === "granted")
      .reduce((sum, reward) => sum + reward.reward_credits, 0),
    pendingCredits: rewardRows
      .filter((reward) => reward.status === "pending")
      .reduce((sum, reward) => sum + reward.reward_credits, 0),
    friends,
  }
}
