"use client"

import * as React from "react"

import {
  NO_CHARACTER,
  readStoredCharacterChoice,
  resolveInitialCharacter,
  storeCharacterChoice,
} from "@/lib/characters/active-character"
import {
  fetchDashboardCharacters,
  type DashboardCharacterItem,
} from "@/lib/guides/character-mention"

export type ActiveCharacterState = {
  characters: DashboardCharacterItem[]
  loading: boolean
  character: DashboardCharacterItem | null
  selectCharacter: (character: DashboardCharacterItem | null) => void
}

/**
 * Loads the user's characters and keeps the last-picked one active across
 * prompt bars and visits. Pass `enabled: false` for signed-out users.
 */
export function useActiveCharacter({ enabled = true }: { enabled?: boolean } = {}): ActiveCharacterState {
  const [characters, setCharacters] = React.useState<DashboardCharacterItem[]>([])
  const [loading, setLoading] = React.useState(enabled)
  const [character, setCharacter] = React.useState<DashboardCharacterItem | null>(null)

  React.useEffect(() => {
    if (!enabled) {
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    void fetchDashboardCharacters()
      .then((items) => {
        if (!active) return
        setCharacters(items)
        setCharacter(resolveInitialCharacter(items, readStoredCharacterChoice()))
      })
      .catch((error) => {
        console.error("Failed to load characters", error)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [enabled])

  const selectCharacter = React.useCallback((next: DashboardCharacterItem | null) => {
    setCharacter(next)
    storeCharacterChoice(next ? next.id : NO_CHARACTER)
  }, [])

  return { characters, loading, character, selectCharacter }
}
