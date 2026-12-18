import { withCharacterRef } from "@/lib/characters/active-character"
import type { AttachedRef } from "@/lib/commands/types"
import { DEFAULT_CHAT_GATEWAY_MODEL } from "@/lib/constants/chat-llm-models"
import type { DashboardCharacterItem } from "@/lib/guides/character-mention"
import type { DashboardAgentHandoff } from "@/lib/chat/dashboard-agent-handoff"
import type { InspoPost } from "@/lib/inspo/types"

/** Slug of the agent skill that holds the recreate workflow (ported from ShortVault). */
export const RECREATE_SKILL_SLUG = "recreate-viral-post"

const LABEL_NAMES: Record<string, string> = {
  hook_type: "Hook",
  setting: "Setting",
  outfit: "Outfit",
  mood: "Mood",
  shot_style: "Shot",
  cta: "Call to action",
}

function mediaRef(id: string, label: string, assetType: "image" | "video", url: string, previewUrl?: string): AttachedRef {
  return {
    id,
    label,
    subtitle: "Viral Inspo",
    category: "asset",
    assetType,
    assetUrl: url,
    previewUrl: previewUrl ?? (assetType === "image" ? url : null),
    serialized: `Reference ${assetType} "${label}": ${url}`,
    chipId: `inspo:${id}`,
    mentionToken: "",
  }
}

/** The post's media as chat references: the video for reels, the slides for carousels, the photo otherwise. */
export function inspoPostRefs(post: InspoPost): AttachedRef[] {
  const name = `@${post.username} ${post.fmt}`
  if (post.format === "Reel" && post.video) {
    return [mediaRef(`inspo-${post.id}-video`, name, "video", post.video, post.thumb)]
  }
  if (post.slides?.length) {
    return post.slides.slice(0, 6).map((s, i) =>
      s.kind === "video"
        ? mediaRef(`inspo-${post.id}-${i}`, `${name} slide ${i + 1}`, "video", s.src, s.poster)
        : mediaRef(`inspo-${post.id}-${i}`, `${name} slide ${i + 1}`, "image", s.src),
    )
  }
  return post.thumb ? [mediaRef(`inspo-${post.id}-photo`, name, "image", post.thumb)] : []
}

/** What the agent is told about the post: everything ShortVault knows, so it can skip re-analysing what is already known. */
export function buildRecreatePrompt(post: InspoPost, characterName: string | null): string {
  const lines = [
    `Recreate this viral ${post.format.toLowerCase()} ${characterName ? `with my character ${characterName}` : "with my character"}. Load the ${RECREATE_SKILL_SLUG} skill first and follow it.`,
    "",
    `Post: @${post.username} on ${post.platform}, ${post.fmt}, ${post.mult}× the creator's median (${post.views} views, ${post.likes ?? "hidden"} likes).`,
  ]
  if (post.video) lines.push(`Video: ${post.video}`)
  if (post.thumb) lines.push(`Cover: ${post.thumb}`)
  if (post.url) lines.push(`Original: ${post.url}`)
  if (post.insight?.sheet) lines.push(`Contact sheet (frames across the video): ${post.insight.sheet}`)
  const labels = Object.entries(post.insight?.labels ?? {})
    .filter(([k]) => k in LABEL_NAMES)
    .map(([k, v]) => `${LABEL_NAMES[k]}: ${v}`)
  if (labels.length) lines.push(`Breakdown: ${labels.join("; ")}`)
  if (post.caption) lines.push(`Caption: ${post.caption.slice(0, 600)}`)
  if (post.insight?.transcript) lines.push(`Transcript: ${post.insight.transcript.slice(0, 1200)}`)
  if (!characterName) lines.push("", "I have no character selected yet. Ask me for a photo of my character before generating.")
  return lines.join("\n")
}

export function buildRecreateHandoff(post: InspoPost, character: DashboardCharacterItem | null, characterName: string | null): DashboardAgentHandoff {
  return {
    prompt: buildRecreatePrompt(post, characterName),
    attachedRefs: withCharacterRef(inspoPostRefs(post), character),
    model: DEFAULT_CHAT_GATEWAY_MODEL,
  }
}
