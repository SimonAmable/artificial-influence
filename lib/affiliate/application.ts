import { normalizeAffiliateCode, validateAffiliateCodeFormat } from "@/lib/affiliate/utils"

export const AFFILIATE_PLATFORMS = [
  "Instagram",
  "TikTok",
  "YouTube",
  "X (Twitter)",
  "Discord",
  "Telegram",
  "Reddit",
  "Fanvue",
  "Newsletter or blog",
  "Other",
] as const

export const AFFILIATE_AUDIENCE_SIZES = ["Under 1k", "1k–10k", "10k–50k", "50k–250k", "250k+"] as const

export type AffiliateApplicationInput = {
  fullName: string
  contactEmail: string
  primaryPlatform: string
  communityLinks: string[]
  audienceSize: string
  promotionPlan: string
  requestedCode: string
  agreed: boolean
}

export type AffiliateApplicationStatus = "pending" | "approved" | "rejected"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normalizeLink(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(withScheme)
    return url.hostname.includes(".") ? url.toString() : null
  } catch {
    return null
  }
}

/** Validates and cleans an application. Returns the clean values or the first problem. */
export function parseAffiliateApplication(
  raw: Partial<Record<keyof AffiliateApplicationInput, unknown>>
): { ok: true; value: AffiliateApplicationInput } | { ok: false; error: string } {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "")

  const fullName = text(raw.fullName)
  if (!fullName || fullName.length > 120) return { ok: false, error: "Enter your name." }

  const contactEmail = text(raw.contactEmail).toLowerCase()
  if (!EMAIL_PATTERN.test(contactEmail) || contactEmail.length > 320) {
    return { ok: false, error: "Enter a valid email." }
  }

  const primaryPlatform = text(raw.primaryPlatform)
  if (!(AFFILIATE_PLATFORMS as readonly string[]).includes(primaryPlatform)) {
    return { ok: false, error: "Pick your main platform." }
  }

  const linkValues = Array.isArray(raw.communityLinks) ? raw.communityLinks : []
  const communityLinks = linkValues
    .map((value) => (typeof value === "string" ? normalizeLink(value) : null))
    .filter((value): value is string => Boolean(value))
    .slice(0, 5)
  if (communityLinks.length === 0) {
    return { ok: false, error: "Add at least one link to your community or profile." }
  }

  const audienceSize = text(raw.audienceSize)
  if (!(AFFILIATE_AUDIENCE_SIZES as readonly string[]).includes(audienceSize)) {
    return { ok: false, error: "Pick your audience size." }
  }

  const promotionPlan = text(raw.promotionPlan)
  if (promotionPlan.length < 10) return { ok: false, error: "Tell us a little about how you'd share it." }
  if (promotionPlan.length > 2000) return { ok: false, error: "Keep the plan under 2000 characters." }

  const codeRaw = text(raw.requestedCode)
  if (!validateAffiliateCodeFormat(codeRaw)) {
    return { ok: false, error: "Your code must be 4–20 letters or numbers." }
  }

  if (raw.agreed !== true) return { ok: false, error: "Accept the affiliate agreement to apply." }

  return {
    ok: true,
    value: {
      fullName,
      contactEmail,
      primaryPlatform,
      communityLinks,
      audienceSize,
      promotionPlan,
      requestedCode: normalizeAffiliateCode(codeRaw),
      agreed: true,
    },
  }
}
