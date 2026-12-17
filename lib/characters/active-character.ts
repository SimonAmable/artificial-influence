import type { AttachedRef } from "@/lib/commands/types"
import {
  characterReferenceId,
  getCharacterDisplayName,
  type DashboardCharacterItem,
} from "@/lib/guides/character-mention"

/**
 * The character the user last picked in a prompt bar. Shared by the image page
 * and the agent chat so a pick in one carries over to the other.
 */
const STORAGE_KEY = "unican:active-character-id"

/** Stored when the user explicitly chose "No character". */
export const NO_CHARACTER = "none"

export function readStoredCharacterChoice(): string | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function storeCharacterChoice(choice: string): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // Private mode or storage full: the pick just won't persist.
  }
}

/**
 * Resolve which character a prompt bar starts with: the stored pick if it still
 * exists, nothing if the user turned it off, otherwise the newest character.
 */
export function resolveInitialCharacter(
  characters: DashboardCharacterItem[],
  storedChoice: string | null
): DashboardCharacterItem | null {
  if (storedChoice === NO_CHARACTER) return null
  if (storedChoice) {
    const stored = characters.find((item) => item.id === storedChoice)
    if (stored) return stored
  }
  return characters[0] ?? null
}

/** The character as an image reference, the same shape as an @-picked asset. */
export function buildCharacterRef(character: DashboardCharacterItem): AttachedRef {
  const label = getCharacterDisplayName(character)
  const id = characterReferenceId(character)
  return {
    id,
    label,
    subtitle: "Character",
    category: "asset",
    assetType: "image",
    assetUrl: character.url,
    previewUrl: character.url,
    serialized: `Character reference (image) "${label}": ${character.url}`,
    chipId: `character:${id}`,
    mentionToken: "",
  }
}

/** Add the active character to a request's refs unless it is already attached. */
export function withCharacterRef(
  refs: AttachedRef[],
  character: DashboardCharacterItem | null
): AttachedRef[] {
  if (!character) return refs
  const ref = buildCharacterRef(character)
  const alreadyAttached = refs.some(
    (item) => item.id === ref.id || (item.assetUrl && item.assetUrl === ref.assetUrl)
  )
  return alreadyAttached ? refs : [ref, ...refs]
}
