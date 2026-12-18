import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { normalizeInspoLibrary } from "./normalize"
import { buildRecreatePrompt, inspoPostRefs, RECREATE_SKILL_SLUG } from "./recreate"

const open = {
  id: "p1",
  handle: "sierra",
  username: "sierra",
  kind: "Human",
  fmt: "Reel 0:14",
  format: "Reel",
  platform: "Instagram",
  mult: 12.4,
  age: "3d",
  days: 3,
  views: "1.2M",
  likes: "80K",
  comments: "900",
  eng: "6.7%",
  median: "57K",
  caption: "gym mirror check",
  art: { ratio: 0.5625, src: "https://shortvault.app/media/m/a/t.jpg", avatar: "https://shortvault.app/media/m/a/a.jpg" },
  video: "https://shortvault.app/media/m/a/v.mp4",
  url: "https://www.instagram.com/reel/abc/",
  locked: false,
  tags: ["gym"],
  insight: { labels: { hook_type: "Mirror reveal", setting: "Gym" }, transcript: null, sheet: "https://shortvault.app/media/m/a/s.jpg", aiProb: 0.1 },
}

const locked = {
  id: "p2",
  handle: "nova",
  username: "nova",
  kind: "AI",
  fmt: "Photo",
  format: "Photo",
  platform: "Instagram",
  mult: 0,
  views: "•••",
  likes: "•••",
  comments: "•••",
  caption: "",
  art: { ratio: 0.8, blur: "data:image/jpeg;base64,AAAA", src: "javascript:alert(1)" },
  locked: true,
}

describe("normalizeInspoLibrary", () => {
  it("keeps open posts' media and drops anything that is not https", () => {
    const lib = normalizeInspoLibrary({ posts: [open, locked, { id: 3 }], creators: [{ handle: "sierra", art: {} }], stats: { totalPosts: 2, lockedPosts: 1, unlockedPosts: 10 } })
    assert.equal(lib.posts.length, 2)
    assert.equal(lib.posts[0].video, open.video)
    assert.equal(lib.posts[0].insight?.labels.hook_type, "Mirror reveal")
    assert.equal(lib.posts[1].locked, true)
    assert.equal(lib.posts[1].thumb, undefined)
    assert.equal(lib.posts[1].blur, "data:image/jpeg;base64,AAAA")
    assert.equal(lib.stats.unlockedPosts, 10)
    assert.equal(lib.creators.length, 1)
  })

  it("treats a post as locked unless the payload says otherwise", () => {
    const rest: Record<string, unknown> = { ...open }
    delete rest.locked
    const lib = normalizeInspoLibrary({ posts: [rest] })
    assert.equal(lib.posts[0].locked, true)
  })

  it("survives an empty or broken payload", () => {
    assert.equal(normalizeInspoLibrary(null).posts.length, 0)
    assert.equal(normalizeInspoLibrary({ posts: "nope" }).posts.length, 0)
  })
})

describe("recreate handoff", () => {
  const [post] = normalizeInspoLibrary({ posts: [open] }).posts

  it("attaches a reel as a video reference", () => {
    const refs = inspoPostRefs(post)
    assert.equal(refs.length, 1)
    assert.equal(refs[0].assetType, "video")
    assert.equal(refs[0].assetUrl, open.video)
  })

  it("names the skill, the character and the breakdown", () => {
    const prompt = buildRecreatePrompt(post, "Mia")
    assert.match(prompt, new RegExp(RECREATE_SKILL_SLUG))
    assert.match(prompt, /with my character Mia/)
    assert.match(prompt, /Hook: Mirror reveal/)
    assert.match(prompt, /12\.4×/)
  })

  it("asks for a character photo when none is selected", () => {
    assert.match(buildRecreatePrompt(post, null), /Ask me for a photo of my character/)
  })
})
