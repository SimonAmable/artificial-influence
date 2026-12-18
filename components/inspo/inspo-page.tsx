"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import {
  Fire,
  ListBullets,
  Lock,
  MagnifyingGlass,
  Rows,
  SlidersHorizontal,
  SortDescending,
  Sparkle,
  SquaresFour,
  User,
  Users,
  X,
} from "@phosphor-icons/react"

import { InspoAvatar, InspoCard, type InspoCardActions } from "@/components/inspo/inspo-card"
import { InspoDetail } from "@/components/inspo/inspo-detail"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useActiveCharacter } from "@/hooks/use-active-character"
import { saveDashboardAgentHandoff } from "@/lib/chat/dashboard-agent-handoff"
import { getCharacterDisplayName } from "@/lib/guides/character-mention"
import { buildRecreateHandoff, buildRecreatePrompt } from "@/lib/inspo/recreate"
import type { InspoLibrary, InspoPost } from "@/lib/inspo/types"
import { setInspoViewPrefs, useInspoViewPrefs, type InspoLayout, type InspoSize } from "@/lib/inspo/view-prefs"
import { cn } from "@/lib/utils"

type Sort = "outperformance" | "trending" | "newest" | "views"
type When = "any" | "7" | "30" | "90"

const SORTS: Array<[Sort, string]> = [
  ["outperformance", "Outperformance"],
  ["trending", "Trending now"],
  ["newest", "Newest"],
  ["views", "Most views"],
]
const WHEN: Array<[When, string]> = [
  ["any", "Any time"],
  ["7", "Last 7 days"],
  ["30", "Last 30 days"],
  ["90", "Last 90 days"],
]
const MIN_WIDTH: Record<InspoSize, number> = { s: 170, m: 240, l: 340 }

const views = (s: string) => (parseFloat(s) || 0) * (s.endsWith("M") ? 1e6 : s.endsWith("K") ? 1e3 : 1)
const compact = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n)

function searchText(p: InspoPost) {
  return [p.username, p.caption, p.fmt, ...p.tags, ...Object.values(p.insight?.labels ?? {})].join(" ").toLowerCase()
}

/** Masonry that deals cards round-robin, so reading order follows rank. */
function Masonry({ children, min }: { children: React.ReactNode[]; min: number }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [n, setN] = React.useState(3)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const calc = () => setN(Math.max(1, Math.min(6, Math.floor((el.clientWidth + 20) / (min + 20)))))
    calc()
    const ro = new ResizeObserver(calc)
    ro.observe(el)
    return () => ro.disconnect()
  }, [min])
  return (
    <div ref={ref} className="flex items-start gap-5">
      {Array.from({ length: n }, (_, c) => (
        <div key={c} className="flex min-w-0 flex-1 flex-col gap-7">
          {children.filter((_, i) => i % n === c)}
        </div>
      ))}
    </div>
  )
}

function ViewOptions() {
  const p = useInspoViewPrefs()
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" aria-label="View options" className="h-9 shrink-0 gap-1.5 px-3.5 font-semibold">
          <SlidersHorizontal className="size-4 text-muted-foreground" />
          <span className="max-md:hidden">View</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-[290px] flex-col gap-4 p-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[13px] font-semibold">Layout</legend>
          <ToggleGroup
            type="single"
            variant="outline"
            value={p.layout}
            onValueChange={(v) => v && setInspoViewPrefs({ layout: v as InspoLayout })}
            aria-label="Layout"
            className="w-full"
          >
            <ToggleGroupItem value="masonry" className="h-9 flex-1 gap-1.5"><Rows className="size-4 rotate-90" />Masonry</ToggleGroupItem>
            <ToggleGroupItem value="grid" className="h-9 flex-1 gap-1.5"><SquaresFour className="size-4" />Grid</ToggleGroupItem>
            <ToggleGroupItem value="list" className="h-9 flex-1 gap-1.5"><ListBullets className="size-4" />List</ToggleGroupItem>
          </ToggleGroup>
        </fieldset>
        <fieldset className="flex flex-col gap-2" disabled={p.layout === "list"}>
          <legend className="mb-2 text-[13px] font-semibold">Size</legend>
          <ToggleGroup
            type="single"
            variant="outline"
            value={p.size}
            onValueChange={(v) => v && setInspoViewPrefs({ size: v as InspoSize })}
            aria-label="Size"
            className="w-full"
            disabled={p.layout === "list"}
          >
            {(
              [
                ["s", "Small"],
                ["m", "Medium"],
                ["l", "Large"],
              ] as const
            ).map(([v, l]) => (
              <ToggleGroupItem key={v} value={v} className="h-9 flex-1">{l}</ToggleGroupItem>
            ))}
          </ToggleGroup>
        </fieldset>
        <label className="flex items-center justify-between gap-3 text-sm">
          Show details
          <Switch checked={p.details} onCheckedChange={(v) => setInspoViewPrefs({ details: v })} />
        </label>
      </PopoverContent>
    </Popover>
  )
}

export function InspoPage({
  library,
  error,
  signedIn,
  fullAccess,
}: {
  library: InspoLibrary
  error: string | null
  signedIn: boolean
  fullAccess: boolean
}) {
  const router = useRouter()
  const prefs = useInspoViewPrefs()
  const { character } = useActiveCharacter({ enabled: signedIn })
  const characterName = character ? getCharacterDisplayName(character) : null

  const [query, setQuery] = React.useState("")
  const [who, setWho] = React.useState<"all" | "ai" | "human">("all")
  const [format, setFormat] = React.useState<"all" | InspoPost["format"]>("all")
  const [when, setWhen] = React.useState<When>("any")
  const [twoX, setTwoX] = React.useState(false)
  const [creator, setCreator] = React.useState<string | null>(null)
  const [sort, setSort] = React.useState<Sort>("outperformance")
  const [openPost, setOpenPost] = React.useState<InspoPost | null>(null)
  const pinMark = React.useRef<HTMLDivElement>(null)
  const [pinned, setPinned] = React.useState(false)

  // Once the filter bar is pinned under the floating header, its background also fills behind the header.
  React.useEffect(() => {
    const el = pinMark.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setPinned(!e.isIntersecting && e.boundingClientRect.top < 60), {
      rootMargin: "-56px 0px 0px 0px",
      threshold: 0,
    })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const indexed = React.useMemo(() => library.posts.map((p) => ({ p, text: searchText(p) })), [library.posts])

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    const hot = (p: InspoPost) => p.mult / (1 + p.days / 14)
    const list = indexed
      .filter(({ p, text }) => {
        if (q && !text.includes(q)) return false
        if (who !== "all" && (who === "ai") !== (p.kind === "AI")) return false
        if (format !== "all" && p.format !== format) return false
        if (when !== "any" && p.days > Number(when)) return false
        if (twoX && !p.locked && p.mult < 2) return false
        if (creator && p.handle !== creator) return false
        return true
      })
      .map(({ p }) => p)
    // Open posts first, so free users see what they can use before the locked teasers.
    return list.sort((a, b) => {
      if (a.locked !== b.locked) return a.locked ? 1 : -1
      if (sort === "newest") return a.days - b.days
      if (sort === "views") return views(b.views) - views(a.views)
      if (sort === "trending") return hot(b) - hot(a)
      return b.mult - a.mult
    })
  }, [indexed, query, who, format, when, twoX, creator, sort])

  const active = !!query || who !== "all" || format !== "all" || when !== "any" || twoX || !!creator
  const reset = () => {
    setQuery("")
    setWho("all")
    setFormat("all")
    setWhen("any")
    setTwoX(false)
    setCreator(null)
  }

  const topCreators = React.useMemo(
    () =>
      [...library.creators]
        .filter((c) => c.posts > 0)
        .sort((a, b) => views(b.followers) - views(a.followers))
        .slice(0, 24),
    [library.creators],
  )

  const goUnlock = React.useCallback(() => {
    router.push(signedIn ? "/pricing" : "/login?mode=signup&next=/inspo")
  }, [router, signedIn])

  const recreate = React.useCallback(
    (post: InspoPost) => {
      if (!signedIn) {
        router.push("/login?mode=signup&next=/inspo")
        return
      }
      saveDashboardAgentHandoff(buildRecreateHandoff(post, character, characterName))
      router.push(`/chat?new=${Date.now()}`)
    },
    [character, characterName, router, signedIn],
  )

  const copy = React.useCallback(
    async (post: InspoPost) => {
      try {
        await navigator.clipboard.writeText(buildRecreatePrompt(post, characterName))
        toast.success("Recreate brief copied", { description: "Paste it into the agent, or anywhere else." })
      } catch {
        toast.error("Could not copy. Your browser blocked the clipboard.")
      }
    },
    [characterName],
  )

  const actions: InspoCardActions = {
    onOpen: setOpenPost,
    onRecreate: recreate,
    onCopy: (p) => void copy(p),
    onLocked: goUnlock,
    characterAvatar: character?.url ?? null,
  }

  const variant = prefs.layout === "list" ? "list" : prefs.layout === "grid" ? "uniform" : "masonry"
  const cards = filtered.map((post) => (
    <InspoCard key={post.id} post={post} variant={variant} details={prefs.details} actions={actions} />
  ))
  const min = MIN_WIDTH[prefs.size]
  const lockedCount = library.stats.lockedPosts

  return (
    <div className="mx-auto w-full max-w-[1600px] px-4 pt-20 pb-16 sm:pt-24 sm:px-6 md:px-9">
      <header className="flex flex-col gap-3 pb-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-2xl font-extrabold tracking-[0.02em] uppercase sm:text-3xl">Viral Inspo</h1>
          <ul className="flex flex-wrap gap-1.5">
            {[
              `${library.stats.totalPosts.toLocaleString()} posts`,
              `${library.creators.length} creators`,
              library.stats.totalViews > 0 ? `${compact(library.stats.totalViews)} views` : null,
            ]
              .filter(Boolean)
              .map((b) => (
                <li key={b}>
                  <Badge variant="secondary" className="px-2.5 py-1 text-xs font-medium text-muted-foreground tabular-nums">{b}</Badge>
                </li>
              ))}
          </ul>
        </div>
        <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
          Recreate what&apos;s working. Pick a post that beat its creator&apos;s usual numbers and make it with your character in one click.
        </p>
      </header>

      <div ref={pinMark} aria-hidden className="h-px" />
      <div
        className={cn(
          "sticky top-14 z-20 -mx-4 px-4 py-2 sm:-mx-6 sm:px-6 md:-mx-9 md:px-9",
          pinned &&
            "bg-background before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-14 before:bg-background",
        )}
      >
        <div role="toolbar" aria-label="Filters" className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto [&>*]:shrink-0">
          <div className="relative w-56 max-sm:w-40">
            <MagnifyingGlass className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search hooks, outfits, captions"
              aria-label="Search posts"
              className="h-9 pl-9"
            />
          </div>
          <ToggleGroup type="single" variant="outline" value={who} onValueChange={(v) => setWho((v || "all") as typeof who)} aria-label="Who made it">
            <ToggleGroupItem value="all" className="h-9 gap-1.5 px-3" title="Everyone"><Users className="size-4" /><span className="max-md:hidden">All</span></ToggleGroupItem>
            <ToggleGroupItem value="ai" className="h-9 gap-1.5 px-3" title="AI-generated creators"><Sparkle className="size-4" /><span className="max-md:hidden">AI</span></ToggleGroupItem>
            <ToggleGroupItem value="human" className="h-9 gap-1.5 px-3" title="Human creators"><User className="size-4" /><span className="max-md:hidden">Human</span></ToggleGroupItem>
          </ToggleGroup>
          <Button
            variant={twoX ? "default" : "outline"}
            size="sm"
            aria-pressed={twoX}
            onClick={() => setTwoX((v) => !v)}
            className="h-9 gap-1.5 px-3"
            title="2× the creator's median or more"
          >
            <Fire className="size-4" weight={twoX ? "fill" : "regular"} />
            2×+
          </Button>
          <Select value={format} onValueChange={(v) => setFormat(v as typeof format)}>
            <SelectTrigger aria-label="Format" className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All formats</SelectItem>
              <SelectItem value="Reel">Reels</SelectItem>
              <SelectItem value="Carousel">Carousels</SelectItem>
              <SelectItem value="Photo">Photos</SelectItem>
            </SelectContent>
          </Select>
          <Select value={when} onValueChange={(v) => setWhen(v as When)}>
            <SelectTrigger aria-label="Posted" className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              {WHEN.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
          {active && (
            <Button variant="ghost" size="sm" className="h-9 gap-1" onClick={reset}>
              <X className="size-4" />
              Clear
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
              <SelectTrigger aria-label="Sort" className="h-9 font-semibold">
                <SortDescending className="size-4 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {SORTS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
              </SelectContent>
            </Select>
            <ViewOptions />
          </div>
        </div>
      </div>

      {!fullAccess && lockedCount > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-secondary px-5 py-3">
          <p className="flex items-center gap-2 text-sm">
            <Lock className="size-4 shrink-0" weight="bold" />
            <span>
              <span className="font-semibold">{lockedCount.toLocaleString()} posts are locked.</span> You see the top{" "}
              {library.stats.unlockedPosts ?? 10} with full numbers. Any credit pack or plan unlocks everything.
            </span>
          </p>
          <Button size="sm" onClick={goUnlock}>Unlock everything</Button>
        </div>
      )}

      {topCreators.length > 0 && (
        <section aria-label="Creators" className="mt-4">
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {topCreators.map((c) => {
              const on = creator === c.handle
              return (
                <button
                  key={c.handle}
                  type="button"
                  onClick={() => setCreator(on ? null : c.handle)}
                  aria-pressed={on}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-full border py-1 pr-3.5 pl-1 text-left transition-colors",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted",
                  )}
                >
                  <InspoAvatar src={c.avatar} className="size-8" />
                  <span className="flex flex-col leading-tight">
                    <span className="max-w-[9rem] truncate text-[13px] font-semibold">{c.name}</span>
                    <span className={cn("text-[11px] tabular-nums", on ? "text-primary-foreground/80" : "text-muted-foreground")}>
                      {c.followers} followers{c.kind === "AI-generated" ? " · AI" : ""}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )}

      <div className="mt-5">
        {error ? (
          <div className="mx-auto flex max-w-sm flex-col items-center gap-3 rounded-2xl bg-card px-6 py-12 text-center">
            <h2 className="text-lg font-semibold">The library is not available</h2>
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button onClick={() => router.refresh()}>Try again</Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mx-auto flex max-w-sm flex-col items-center gap-3 rounded-2xl bg-card px-6 py-12 text-center">
            <h2 className="text-lg font-semibold">No posts match</h2>
            <p className="text-sm text-muted-foreground">Loosen a filter or search for something else.</p>
            <Button onClick={reset}>Clear filters</Button>
          </div>
        ) : prefs.layout === "masonry" ? (
          <Masonry min={min}>{cards}</Masonry>
        ) : prefs.layout === "list" ? (
          <div className="flex flex-col gap-2.5">{cards}</div>
        ) : (
          <div className="grid gap-x-5 gap-y-7" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}px, 100%), 1fr))` }}>
            {cards}
          </div>
        )}
      </div>

      <InspoDetail
        post={openPost}
        onClose={() => setOpenPost(null)}
        onRecreate={recreate}
        onCopy={(p) => void copy(p)}
        characterName={characterName}
      />
    </div>
  )
}
