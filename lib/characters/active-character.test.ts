import assert from "node:assert/strict"
import test from "node:test"

import {
  NO_CHARACTER,
  buildCharacterRef,
  resolveInitialCharacter,
  withCharacterRef,
} from "@/lib/characters/active-character"
import type { AttachedRef } from "@/lib/commands/types"
import type { DashboardCharacterItem } from "@/lib/guides/character-mention"

const mia: DashboardCharacterItem = {
  id: "gen-mia",
  url: "https://cdn.example/mia.png",
  prompt: null,
  displayName: "Mia",
  assetId: "asset-mia",
}
const zoe: DashboardCharacterItem = {
  id: "gen-zoe",
  url: "https://cdn.example/zoe.png",
  prompt: null,
  displayName: "Zoe",
  assetId: null,
}

test("starts with the stored pick when it still exists", () => {
  assert.equal(resolveInitialCharacter([mia, zoe], "gen-zoe"), zoe)
})

test("falls back to the newest character when the stored pick is gone or unset", () => {
  assert.equal(resolveInitialCharacter([mia, zoe], "gen-deleted"), mia)
  assert.equal(resolveInitialCharacter([mia, zoe], null), mia)
  assert.equal(resolveInitialCharacter([], null), null)
})

test("respects an explicit No character choice", () => {
  assert.equal(resolveInitialCharacter([mia, zoe], NO_CHARACTER), null)
})

test("character ref is an image asset ref using the library asset id when linked", () => {
  const ref = buildCharacterRef(mia)
  assert.equal(ref.id, "asset:asset-mia")
  assert.equal(ref.category, "asset")
  assert.equal(ref.assetType, "image")
  assert.equal(ref.assetUrl, mia.url)
  assert.equal(ref.label, "Mia")
  assert.equal(buildCharacterRef(zoe).id, "generation:gen-zoe")
})

test("adds the character first, once, and leaves refs alone without one", () => {
  const brand = { id: "brand:1", label: "Brand", category: "brand", serialized: "", chipId: "c1", mentionToken: "@brand" } satisfies AttachedRef
  const added = withCharacterRef([brand], mia)
  assert.deepEqual(
    added.map((ref) => ref.id),
    ["asset:asset-mia", "brand:1"]
  )
  assert.equal(withCharacterRef(added, mia).length, 2)
  assert.deepEqual(withCharacterRef([brand], null), [brand])
})

test("does not duplicate a character already attached by URL from the @ picker", () => {
  const picked = { ...buildCharacterRef(mia), id: "asset:other-id", chipId: "x" }
  assert.equal(withCharacterRef([picked], mia).length, 1)
})
