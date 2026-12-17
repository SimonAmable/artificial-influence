"use client"

import * as React from "react"

import type { ReferralOverview } from "@/lib/referrals/shared"

type State = {
  overview: ReferralOverview | null
  loading: boolean
  error: string | null
}

/** Loads the signed-in user's invite link and stats. Call `load()` to fetch or refresh. */
export function useReferralOverview({ auto = false }: { auto?: boolean } = {}) {
  const [state, setState] = React.useState<State>({ overview: null, loading: false, error: null })
  const inFlight = React.useRef(false)

  const load = React.useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    setState((current) => ({ ...current, loading: true, error: null }))
    try {
      const response = await fetch("/api/referrals", { cache: "no-store" })
      if (!response.ok) throw new Error("Could not load your invite link")
      const overview = (await response.json()) as ReferralOverview
      setState({ overview, loading: false, error: null })
    } catch (error) {
      setState((current) => ({
        ...current,
        loading: false,
        error: error instanceof Error ? error.message : "Could not load your invite link",
      }))
    } finally {
      inFlight.current = false
    }
  }, [])

  React.useEffect(() => {
    if (auto) void load()
  }, [auto, load])

  return { ...state, load }
}
