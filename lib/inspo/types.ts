/** One post from the ShortVault library, as Viral Inspo shows it. Locked posts carry no media, caption or numbers. */
export type InspoPost = {
  id: string
  /** Creator key: plain handle on Instagram, `prefix:handle` elsewhere. */
  handle: string
  username: string
  kind: "AI" | "Human"
  /** Short format title, like "Reel 0:14" or "Carousel 5". */
  fmt: string
  format: "Reel" | "Photo" | "Carousel"
  platform: string
  /** How many times the creator's median this post did. 0 when locked. */
  mult: number
  age: string
  days: number
  views: string
  likes: string | null
  comments: string
  eng: string | null
  median: string
  caption: string
  ratio: number
  /** Blurred preview (a tiny data URL), sent for every post. */
  blur?: string
  avatar?: string
  thumb?: string
  video?: string
  url?: string
  slides?: Array<{ kind: "image" | "video"; src: string; poster?: string }>
  duration?: number
  locked: boolean
  tags: string[]
  insight?: {
    labels: Record<string, string>
    transcript: string | null
    sheet?: string
    aiProb: number | null
  }
}

export type InspoCreator = {
  handle: string
  username: string
  name: string
  platform: string
  kind: "AI-generated" | "Human"
  posts: number
  followers: string
  median: string
  best: string
  avatar?: string
}

export type InspoLibrary = {
  posts: InspoPost[]
  creators: InspoCreator[]
  stats: {
    totalPosts: number
    lockedPosts: number
    unlockedPosts: number | null
    totalViews: number
    topMult: number
  }
}
