/** Invite-a-friend program rules. Keep in step with the referral SQL functions. */
export const REFERRAL_YEARLY_LIMIT = 12
export const REFERRAL_HOLD_DAYS = 14
/** The purchase size used in "they buy X, you get X" copy ($20). */
export const REFERRAL_EXAMPLE_CREDITS = 2000
/** Free credits an invited friend gets when they sign up. Keep in step with claim_referral. */
export const REFERRAL_SIGNUP_BONUS_CREDITS = 100

/** Cookie set by /r/<code>, read once the visitor has an account. */
export const REFERRAL_INVITE_COOKIE = "invite_code"
export const REFERRAL_INVITE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30

const INVITE_CODE_PATTERN = /^[A-Z0-9]{8}$/

export function normalizeInviteCode(raw: string | null | undefined): string | null {
  const code = (raw ?? "").trim().toUpperCase()
  return INVITE_CODE_PATTERN.test(code) ? code : null
}

export function buildInviteUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/r/${code}`
}

/** "https://unican.ai/r/ABCD2345" → "unican.ai/r/ABCD2345" for display. */
export function displayInviteUrl(url: string): string {
  return url.replace(/^https?:\/\//, "")
}

/** 1 credit = 1 cent. */
export function formatCreditsAsDollars(credits: number): string {
  const dollars = Math.max(0, credits) / 100
  return Number.isInteger(dollars)
    ? `$${dollars.toLocaleString("en-US")}`
    : `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Shows enough of a friend to recognise them without exposing their email. */
export function maskFriendName(fullName: string | null | undefined, email: string | null | undefined): string {
  const name = fullName?.trim()
  if (name) {
    const [first, ...rest] = name.split(/\s+/)
    const lastInitial = rest.length > 0 ? ` ${rest[rest.length - 1][0]?.toUpperCase()}.` : ""
    return `${first}${lastInitial}`
  }
  const local = email?.split("@")[0]?.trim()
  if (local) {
    return local.length <= 2 ? `${local[0]}…` : `${local.slice(0, 2)}…`
  }
  return "A friend"
}

export type ReferralFriendStatus = "joined" | "pending" | "granted" | "voided" | "capped"

export type ReferralFriend = {
  id: string
  name: string
  joinedAt: string
  status: ReferralFriendStatus
  rewardCredits: number
  availableAt: string | null
}

export type ReferralOverview = {
  code: string
  inviteUrl: string
  usedThisYear: number
  yearlyLimit: number
  earnedCredits: number
  pendingCredits: number
  friends: ReferralFriend[]
}

export const REFERRAL_STATUS_LABELS: Record<ReferralFriendStatus, string> = {
  joined: "Joined, no purchase yet",
  pending: "Purchased, reward on hold",
  granted: "Reward paid",
  voided: "Refunded, no reward",
  capped: "Over the yearly limit",
}
