import assert from "node:assert/strict"
import test from "node:test"
import { estimateStudioToolCredits } from "./estimate-credits.ts"

test("custom studio tools cost 5 credits at 1K and 10 at 4K", () => {
  assert.equal(estimateStudioToolCredits({ outputTier: "1k" }), 5)
  assert.equal(estimateStudioToolCredits({ outputTier: "4k" }), 10)
})

test("custom studio tools default to the 4K price", () => {
  assert.equal(estimateStudioToolCredits(), 10)
})
