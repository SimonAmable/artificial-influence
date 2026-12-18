"use client"

import * as React from "react"
import { ChatCircle, Copy, Eye, Heart, Lock, MagicWand, Percent } from "@phosphor-icons/react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { InspoPost } from "@/lib/inspo/types"
import { cn } from "@/lib/utils"

export type InspoCardVariant = "masonry" | "uniform" | "list"

export type InspoCardActions = {
  onOpen: (post: InspoPost) => void
  onRecreate: (post: InspoPost) => void
  onCopy: (post: InspoPost) => void
  onLocked: () => void
  characterAvatar: string | null
}

/** How far above the creator's median the post did. */
export function MultiplierChip({ value, className }: { value: number; className?: string }) {
  const label = value >= 100 ? Math.round(value).toString() : value.toFixed(1).replace(/\.0$/, "")
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full bg-orange-500 px-2 py-0.5 text-sm font-extrabold tabular-nums leading-tight tracking-tight text-white shadow-[0_0_10px_1px_rgb(249_115_22/0.55)]",
        className,
      )}
      title={`${label}× the creator's median`}
    >
      {label}×
    </span>
  )
}

function Metric({ icon: Icon, label, children }: { icon: typeof Eye; label: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1 tabular-nums" title={label}>
      <Icon className="size-3.5 text-muted-foreground" aria-hidden />
      <span className="sr-only">{label}: </span>
      {children}
    </span>
  )
}

export function InspoMetrics({ post }: { post: InspoPost }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
      <Metric icon={Eye} label="Views">{post.views}</Metric>
      <Metric icon={Heart} label="Likes">{post.likes ?? "—"}</Metric>
      <Metric icon={ChatCircle} label="Comments">{post.comments}</Metric>
      <Metric icon={Percent} label="Engagement rate">{post.eng ?? "—"}</Metric>
    </div>
  )
}

export function InspoAvatar({ src, className }: { src?: string | null; className?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" aria-hidden loading="lazy" className={cn("size-[22px] shrink-0 rounded-full object-cover", className)} />
  }
  return <span aria-hidden className={cn("size-[22px] shrink-0 rounded-full bg-muted", className)} />
}

export function InspoCard({
  post,
  variant,
  details,
  actions,
}: {
  post: InspoPost
  variant: InspoCardVariant
  details: boolean
  actions: InspoCardActions
}) {
  const list = variant === "list"
  const locked = post.locked
  const ratio = list || variant === "uniform" ? 4 / 5 : post.ratio
  const src = locked ? post.blur : post.thumb

  const byline = (
    <div className="flex min-w-0 items-center gap-2">
      <InspoAvatar src={post.avatar} />
      <span className="truncate text-sm font-semibold">{post.username}</span>
      <Badge variant="secondary" className="shrink-0">{post.kind}</Badge>
      <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{post.age}</span>
    </div>
  )

  return (
    <article className={cn("group/card flex gap-2.5", list ? "items-center gap-4 rounded-xl bg-card p-2.5 pr-4" : "flex-col")}>
      <div className={cn("relative", list && "w-24 shrink-0 sm:w-32")}>
        <button
          type="button"
          onClick={() => (locked ? actions.onLocked() : actions.onOpen(post))}
          aria-label={locked ? `Locked post by ${post.username}. Unlock to see it` : `Open ${post.username}'s ${post.fmt}`}
          className="block w-full rounded-xl text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
        >
          <div className="relative isolate overflow-hidden rounded-xl bg-muted" style={{ aspectRatio: ratio }}>
            {src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={src}
                alt=""
                loading="lazy"
                decoding="async"
                className={cn(
                  "size-full object-cover transition-[filter] duration-200 group-hover/card:brightness-110",
                  locked && "scale-150 blur-2xl",
                )}
              />
            ) : null}
            {!list && (
              <span className="absolute top-2.5 right-2.5 rounded-full bg-black/55 px-2 py-0.5 text-xs text-white backdrop-blur">{post.fmt}</span>
            )}
            {locked && (
              <span className="absolute inset-0 grid place-items-center bg-black/25">
                <span className="grid size-11 place-items-center rounded-full bg-black/55 text-white backdrop-blur">
                  <Lock className="size-5" weight="bold" />
                </span>
              </span>
            )}
          </div>
        </button>
        {locked ? (
          <span className="absolute top-2.5 left-2.5 rounded-full bg-black/55 px-2.5 py-1 text-xs font-bold text-white backdrop-blur">Locked</span>
        ) : (
          <MultiplierChip value={post.mult} className={cn("absolute bottom-3 left-3", list && "bottom-2 left-2 scale-90")} />
        )}
        {!locked && !list && (
          <div className="absolute right-2.5 bottom-2.5 flex items-center gap-1.5 opacity-0 transition-opacity group-focus-within/card:opacity-100 group-hover/card:opacity-100 max-md:opacity-100">
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              aria-label="Copy a recreate brief"
              title="Copy a recreate brief"
              className="bg-black/55 text-white backdrop-blur hover:bg-black/70"
              onClick={() => actions.onCopy(post)}
            >
              <Copy className="size-4" />
            </Button>
            <Button
              type="button"
              size="sm"
              className="gap-1.5 pl-1.5 shadow-lg"
              onClick={() => actions.onRecreate(post)}
            >
              {actions.characterAvatar ? (
                <InspoAvatar src={actions.characterAvatar} className="size-5 ring-2 ring-background" />
              ) : (
                <MagicWand className="ml-1 size-4" weight="fill" />
              )}
              Recreate
            </Button>
          </div>
        )}
      </div>
      {list ? (
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {byline}
          {details && post.caption && <p className="line-clamp-2 text-sm text-muted-foreground">{post.caption}</p>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <InspoMetrics post={post} />
            <span className="rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">{post.fmt}</span>
          </div>
        </div>
      ) : (
        <>
          {details ? byline : <span className="truncate text-[13px] font-semibold">{post.username}</span>}
          {details && <InspoMetrics post={post} />}
        </>
      )}
      {list && !locked && (
        <Button type="button" size="sm" className="shrink-0" onClick={() => actions.onRecreate(post)}>
          <MagicWand className="size-4" weight="fill" />
          <span className="max-sm:hidden">Recreate</span>
        </Button>
      )}
    </article>
  )
}
