import assert from "node:assert/strict"
import test from "node:test"
import { estimateStudioToolCredits } from "@/lib/image/studio-tools/estimate-credits"

test("GPT Image 2.6 Flare studio tools quote high quality, not the flat model_cost", () => {
  const quoted = estimateStudioToolCredits({
    baseModelIdentifier: "openai/gpt-image-2.6/flare",
    model_cost: 25,
    pricing_config: {
      strategy: "tiered_per_output",
      defaultCredits: 20,
      dimensions: [
        { parameter: "quality", values: { low: 10, medium: 20, high: 40 } },
      ],
    },
  })

  assert.equal(quoted, 40)
})

test("GPT Image 2.6 Flare studio tools still quote high when pricing_config is missing", () => {
  const quoted = estimateStudioToolCredits({
    baseModelIdentifier: "openai/gpt-image-2.6/flare",
    model_cost: 25,
    pricing_config: null,
  })

  assert.equal(quoted, 40)
})
