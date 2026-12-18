import assert from "node:assert/strict"
import test from "node:test"
import {
  STUDIO_IMAGE_FALLBACK_CHAIN,
  getStudioToolFalQualityParams,
  isModerationGenerationFailure,
  isStudioImageFallbackModel,
  isStudioImageToolTag,
} from "@/lib/image/studio-tools/moderation-fallback"

test("isStudioImageToolTag recognizes proprietary studio tools only", () => {
  assert.equal(isStudioImageToolTag("face_swap"), true)
  assert.equal(isStudioImageToolTag("character_swap"), true)
  assert.equal(isStudioImageToolTag("outfit_swap"), true)
  assert.equal(isStudioImageToolTag("pose_recreate"), true)
  assert.equal(isStudioImageToolTag("shot_recreate"), true)
  assert.equal(isStudioImageToolTag("carousel_shots"), false)
  assert.equal(isStudioImageToolTag("image"), false)
  assert.equal(isStudioImageToolTag(null), false)
})

test("isModerationGenerationFailure only matches moderation-like errors", () => {
  assert.equal(isModerationGenerationFailure(new Error("content_policy_violation")), true)
  assert.equal(isModerationGenerationFailure(new Error("flagged by safety filter")), true)
  assert.equal(isModerationGenerationFailure(new Error("Fal generation timed out")), false)
  assert.equal(isModerationGenerationFailure(new Error("Insufficient credits")), false)
})

test("studio fallback chain starts with gpt image 2.6 sunburst", () => {
  assert.deepEqual(STUDIO_IMAGE_FALLBACK_CHAIN, [
    "openai/gpt-image-2.6/sunburst",
    "google/nano-banana-2.1",
    "wavespeed-ai/qwen-image-2.1",
  ])
})

test("isStudioImageFallbackModel matches the rescue ladder", () => {
  assert.equal(isStudioImageFallbackModel("openai/gpt-image-2.6/sunburst"), true)
  assert.equal(isStudioImageFallbackModel("custom/character-swap"), false)
})

test("studio tool quality params use the locked generation tier per model", () => {
  assert.deepEqual(getStudioToolFalQualityParams("google/nano-banana-2.1"), {
    resolutionPreset: "1K",
  })
  assert.deepEqual(getStudioToolFalQualityParams("openai/gpt-image-2.6/sunburst"), { quality: "low" })
  assert.deepEqual(getStudioToolFalQualityParams("wavespeed-ai/qwen-image-2.1"), {
    resolution: "1k",
  })
})
