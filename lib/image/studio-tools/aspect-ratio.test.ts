import assert from "node:assert/strict"
import test from "node:test"
import { snapToSupportedAspectRatio } from "./aspect-ratio.ts"

test("snaps pixel sizes to the nearest supported ratio", () => {
  assert.equal(snapToSupportedAspectRatio(1080, 1920), "9:16")
  assert.equal(snapToSupportedAspectRatio(1920, 1080), "16:9")
  assert.equal(snapToSupportedAspectRatio(1000, 1000), "1:1")
  assert.equal(snapToSupportedAspectRatio(1080, 1350), "4:5")
  assert.equal(snapToSupportedAspectRatio(0, 10), null)
})
