import "server-only"

import { normalizeInspoLibrary } from "@/lib/inspo/normalize"
import type { InspoLibrary } from "@/lib/inspo/types"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

const SHORTVAULT_URL = process.env.SHORTVAULT_URL || "https://shortvault.app"

/** Anyone who has paid once (a fulfilled credit pack or any subscription) sees the whole library. */
export async function hasInspoFullAccess(userId: string | null): Promise<boolean> {
  if (!userId) return false
  const supabase = createServiceRoleClient()
  if (!supabase) return false
  const [purchases, subscriptions] = await Promise.all([
    supabase.from("credit_purchases").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "fulfilled"),
    supabase.from("subscriptions").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ])
  return (purchases.count ?? 0) > 0 || (subscriptions.count ?? 0) > 0
}

const EMPTY: InspoLibrary = {
  posts: [],
  creators: [],
  stats: { totalPosts: 0, lockedPosts: 0, unlockedPosts: null, totalViews: 0, topMult: 0 },
}

/**
 * The ShortVault library. With `full` every post is open; otherwise only the top posts are,
 * and ShortVault itself leaves media, captions and numbers out of the locked ones.
 */
export async function fetchInspoLibrary(full: boolean): Promise<{ library: InspoLibrary; error: string | null }> {
  const secret = process.env.SHORTVAULT_PARTNER_SECRET
  if (!secret) return { library: EMPTY, error: "Viral Inspo is not connected yet." }
  try {
    const res = await fetch(`${SHORTVAULT_URL}/api/partner/library?access=${full ? "full" : "free"}`, {
      headers: { Authorization: `Bearer ${secret}` },
      next: { revalidate: 300, tags: ["inspo-library"] },
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      console.error("[inspo] library fetch failed", res.status)
      return { library: EMPTY, error: "Could not load the library. Try again in a minute." }
    }
    return { library: normalizeInspoLibrary(await res.json()), error: null }
  } catch (error) {
    console.error("[inspo] library fetch error", error instanceof Error ? error.message : error)
    return { library: EMPTY, error: "Could not load the library. Try again in a minute." }
  }
}
