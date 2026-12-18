"use client"

import { useSyncExternalStore } from "react"

export type InspoLayout = "masonry" | "grid" | "list"
export type InspoSize = "s" | "m" | "l"
export type InspoViewPrefs = { layout: InspoLayout; size: InspoSize; details: boolean }

const KEY = "unican:inspo-view-prefs"
const DEFAULTS: InspoViewPrefs = { layout: "masonry", size: "m", details: true }
const listeners = new Set<() => void>()
let cache: InspoViewPrefs | null = null

function read(): InspoViewPrefs {
  if (cache) return cache
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Partial<InspoViewPrefs> | null
    cache = {
      layout: raw?.layout === "grid" || raw?.layout === "list" ? raw.layout : DEFAULTS.layout,
      size: raw?.size === "s" || raw?.size === "l" ? raw.size : DEFAULTS.size,
      details: typeof raw?.details === "boolean" ? raw.details : DEFAULTS.details,
    }
  } catch {
    cache = DEFAULTS
  }
  return cache
}

export function setInspoViewPrefs(patch: Partial<InspoViewPrefs>) {
  cache = { ...read(), ...patch }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(cache))
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
  listeners.forEach((fn) => fn())
}

/** Layout, size and details choices, remembered across visits. */
export function useInspoViewPrefs(): InspoViewPrefs {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    read,
    () => DEFAULTS,
  )
}
