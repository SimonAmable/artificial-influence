import type { InspoCreator, InspoLibrary, InspoPost } from "@/lib/inspo/types"

type Raw = Record<string, unknown>

const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined)
const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback)
const httpsUrl = (v: unknown): string | undefined => {
  const s = str(v)
  return s && s.startsWith("https://") ? s : undefined
}

/** Analysis values that mean "nothing here"; shown as nothing. */
const EMPTY_LABEL = new Set(["", "none", "n/a", "unknown", "null"])

function normalizePost(raw: Raw): InspoPost | null {
  const id = str(raw.id)
  const handle = str(raw.handle)
  if (!id || !handle) return null
  const art = (raw.art ?? {}) as Raw
  const insight = raw.insight as Raw | undefined
  const format = raw.format === "Reel" || raw.format === "Carousel" ? raw.format : "Photo"
  const slides = Array.isArray(raw.slides)
    ? (raw.slides as Raw[]).flatMap((s) => {
        const src = httpsUrl(s.src)
        if (!src) return []
        return [{ kind: s.kind === "video" ? ("video" as const) : ("image" as const), src, poster: httpsUrl(s.poster) }]
      })
    : undefined
  const blur = str(art.blur)
  return {
    id,
    handle,
    username: str(raw.username) ?? handle,
    kind: raw.kind === "AI" ? "AI" : "Human",
    fmt: str(raw.fmt) ?? format,
    format,
    platform: str(raw.platform) ?? "Instagram",
    mult: num(raw.mult),
    age: str(raw.age) ?? "",
    days: num(raw.days),
    views: str(raw.views) ?? "—",
    likes: raw.likes === null ? null : (str(raw.likes) ?? "—"),
    comments: str(raw.comments) ?? "—",
    eng: raw.eng === null ? null : (str(raw.eng) ?? null),
    median: str(raw.median) ?? "—",
    caption: typeof raw.caption === "string" && raw.caption !== "No caption" ? raw.caption : "",
    ratio: Math.min(Math.max(num(art.ratio, 0.8), 0.4), 2),
    blur: blur && blur.startsWith("data:image/") ? blur : undefined,
    avatar: httpsUrl(art.avatar),
    thumb: httpsUrl(art.src),
    video: httpsUrl(raw.video),
    url: httpsUrl(raw.url),
    slides: slides && slides.length > 1 ? slides : undefined,
    duration: typeof raw.dur === "number" ? raw.dur : undefined,
    locked: raw.locked !== false,
    tags: Array.isArray(raw.tags) ? (raw.tags as unknown[]).filter((t): t is string => typeof t === "string") : [],
    insight: insight
      ? {
          labels: Object.fromEntries(
            Object.entries((insight.labels ?? {}) as Raw).filter(
              (e): e is [string, string] => typeof e[1] === "string" && !EMPTY_LABEL.has(e[1].trim().toLowerCase()),
            ),
          ),
          transcript: str(insight.transcript) ?? null,
          sheet: httpsUrl(insight.sheet),
          aiProb: typeof insight.aiProb === "number" ? insight.aiProb : null,
        }
      : undefined,
  }
}

function normalizeCreator(raw: Raw): InspoCreator | null {
  const handle = str(raw.handle)
  if (!handle) return null
  const art = (raw.art ?? {}) as Raw
  return {
    handle,
    username: str(raw.username) ?? handle,
    name: str(raw.name) ?? handle,
    platform: str(raw.platform) ?? "Instagram",
    kind: raw.kind === "AI-generated" ? "AI-generated" : "Human",
    posts: num(raw.posts),
    followers: str(raw.followers) ?? "—",
    median: str(raw.median) ?? "—",
    best: str(raw.best) ?? "—",
    avatar: httpsUrl(art.avatar),
  }
}

/** Validates ShortVault's partner payload and keeps only what the page needs. */
export function normalizeInspoLibrary(raw: unknown): InspoLibrary {
  const body = (raw ?? {}) as Raw
  const posts = Array.isArray(body.posts) ? (body.posts as Raw[]).map(normalizePost).filter((p): p is InspoPost => !!p) : []
  const creators = Array.isArray(body.creators)
    ? (body.creators as Raw[]).map(normalizeCreator).filter((c): c is InspoCreator => !!c)
    : []
  const stats = (body.stats ?? {}) as Raw
  return {
    posts,
    creators,
    stats: {
      totalPosts: num(stats.totalPosts, posts.length),
      lockedPosts: num(stats.lockedPosts, posts.filter((p) => p.locked).length),
      unlockedPosts: typeof stats.unlockedPosts === "number" ? stats.unlockedPosts : null,
      totalViews: num(stats.totalViews),
      topMult: num(stats.topMult),
    },
  }
}
