import assert from "node:assert/strict"
import test from "node:test"

import {
  buildInviteUrl,
  displayInviteUrl,
  formatCreditsAsDollars,
  friendBonusCredits,
  maskFriendName,
  normalizeInviteCode,
} from "@/lib/referrals/shared"
import { parseAffiliateApplication } from "@/lib/affiliate/application"

test("invite codes are 8 uppercase letters or digits", () => {
  assert.equal(normalizeInviteCode(" xxkdb3eq "), "XXKDB3EQ")
  assert.equal(normalizeInviteCode("short"), null)
  assert.equal(normalizeInviteCode("ABCD-123"), null)
  assert.equal(normalizeInviteCode(undefined), null)
})

test("invite links are built and shown without the scheme", () => {
  const url = buildInviteUrl("https://unican.ai/", "XXKDB3EQ")
  assert.equal(url, "https://unican.ai/r/XXKDB3EQ")
  assert.equal(displayInviteUrl(url), "unican.ai/r/XXKDB3EQ")
})

test("credits show as dollars at 1 cent each", () => {
  assert.equal(formatCreditsAsDollars(0), "$0")
  assert.equal(formatCreditsAsDollars(500), "$5")
  assert.equal(formatCreditsAsDollars(10000), "$100")
  assert.equal(formatCreditsAsDollars(1050), "$10.50")
})

test("friend bonus is 10% rounded up, matching the SQL", () => {
  assert.equal(friendBonusCredits(500), 50)
  assert.equal(friendBonusCredits(2500), 250)
  assert.equal(friendBonusCredits(5), 1)
})

test("friend names are masked", () => {
  assert.equal(maskFriendName("Jane Marie Doe", "jane@x.com"), "Jane D.")
  assert.equal(maskFriendName("Jane", null), "Jane")
  assert.equal(maskFriendName(null, "jane.doe@gmail.com"), "ja…")
  assert.equal(maskFriendName("", ""), "A friend")
})

test("affiliate applications are validated and cleaned", () => {
  const good = parseAffiliateApplication({
    fullName: " Sam ",
    contactEmail: "Sam@Example.com",
    primaryPlatform: "Discord",
    communityLinks: ["discord.gg/abc", "", "not a link"],
    audienceSize: "1k–10k",
    promotionPlan: "I run an AI art server and would pin it.",
    requestedCode: "SamArt",
    agreed: true,
  })
  assert.equal(good.ok, true)
  if (good.ok) {
    assert.equal(good.value.contactEmail, "sam@example.com")
    assert.deepEqual(good.value.communityLinks, ["https://discord.gg/abc"])
    assert.equal(good.value.requestedCode, "samart")
  }

  const noAgree = parseAffiliateApplication({ ...(good.ok ? good.value : {}), agreed: false })
  assert.equal(noAgree.ok, false)

  const noLinks = parseAffiliateApplication({ ...(good.ok ? good.value : {}), communityLinks: [""] })
  assert.equal(noLinks.ok, false)
})
