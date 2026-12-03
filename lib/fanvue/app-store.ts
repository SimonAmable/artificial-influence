/**
 * Fanvue App Store listing and legacy plan identifiers.
 */

export type FanvuePlanKey = "free" | "starter" | "pro"


const FANVUE_APP_STORE_BASE = "https://www.fanvue.com/app-store/details"

function trimEnv(value: string | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : null
}

function readEnv(name: string): string | null {
  return trimEnv(process.env[`NEXT_PUBLIC_${name}`])
}

export function getFanvueAppUuid(): string | null {
  return trimEnv(process.env.NEXT_PUBLIC_FANVUE_APP_UUID)
}

export function getFanvueAppStoreListingUrl(): string | null {
  const appUuid = getFanvueAppUuid()
  if (!appUuid) return null
  return `${FANVUE_APP_STORE_BASE}/${appUuid}`
}

export function getFanvuePlanUuid(plan: FanvuePlanKey): string | null {
  switch (plan) {
    case "free":
      return readEnv("FANVUE_PLAN_FREE_UUID")
    case "starter":
      return readEnv("FANVUE_PLAN_STARTER_UUID")
    case "pro":
      return readEnv("FANVUE_PLAN_PRO_UUID")
    default: {
      const _exhaustive: never = plan
      return _exhaustive
    }
  }
}
