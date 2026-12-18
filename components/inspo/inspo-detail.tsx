"use client"

import { ArrowSquareOut, Copy, MagicWand, X } from "@phosphor-icons/react"

import { InspoAvatar, InspoMetrics, MultiplierChip } from "@/components/inspo/inspo-card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import type { InspoPost } from "@/lib/inspo/types"

const LABEL_NAMES: Record<string, string> = {
  hook_type: "Hook",
  setting: "Setting",
  outfit: "Outfit",
  mood: "Mood",
  shot_style: "Shot",
  cta: "Call to action",
}

function PostMedia({ post }: { post: InspoPost }) {
  if (post.format === "Reel" && post.video) {
    return (
      <video
        key={post.id}
        src={post.video}
        poster={post.thumb}
        controls
        autoPlay
        muted
        loop
        playsInline
        className="max-h-[78vh] w-full rounded-2xl bg-black object-contain"
      />
    )
  }
  if (post.slides?.length) {
    return (
      <div className="flex max-h-[78vh] snap-x snap-mandatory gap-2 overflow-x-auto rounded-2xl">
        {post.slides.map((s, i) =>
          s.kind === "video" ? (
            <video key={i} src={s.src} poster={s.poster} controls muted playsInline className="max-h-[78vh] w-full shrink-0 snap-center rounded-2xl bg-black object-contain" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={s.src} alt={`Slide ${i + 1}`} className="max-h-[78vh] w-full shrink-0 snap-center rounded-2xl bg-black object-contain" />
          ),
        )}
      </div>
    )
  }
  return post.thumb ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={post.thumb} alt="" className="max-h-[78vh] w-full rounded-2xl bg-black object-contain" />
  ) : null
}

export function InspoDetail({
  post,
  onClose,
  onRecreate,
  onCopy,
  characterName,
}: {
  post: InspoPost | null
  onClose: () => void
  onRecreate: (post: InspoPost) => void
  onCopy: (post: InspoPost) => void
  characterName: string | null
}) {
  const labels = Object.entries(post?.insight?.labels ?? {}).filter(([k]) => k in LABEL_NAMES)
  return (
    <Dialog open={!!post} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-[calc(100vw-1.5rem)] gap-0 overflow-y-auto p-0 sm:max-w-5xl">
        {post && (
          <div className="grid gap-5 p-4 sm:p-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <PostMedia post={post} />
            <div className="flex min-w-0 flex-col gap-4">
              <div className="flex items-start gap-3">
                <InspoAvatar src={post.avatar} className="size-10" />
                <div className="min-w-0 flex-1">
                  <DialogTitle className="truncate text-lg font-bold">@{post.username}</DialogTitle>
                  <DialogDescription className="text-sm text-muted-foreground">
                    {post.platform} · {post.fmt} · {post.age} ago
                  </DialogDescription>
                </div>
                <DialogClose asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Close">
                    <X className="size-4" />
                  </Button>
                </DialogClose>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <MultiplierChip value={post.mult} className="text-lg" />
                <span className="text-sm text-muted-foreground">the creator&apos;s median ({post.median})</span>
                <Badge variant="secondary">{post.kind}</Badge>
              </div>
              <InspoMetrics post={post} />

              <div className="flex flex-col gap-2 rounded-2xl bg-muted/60 p-3">
                <Button size="lg" className="w-full gap-2" onClick={() => onRecreate(post)}>
                  <MagicWand className="size-5" weight="fill" />
                  {characterName ? `Recreate with ${characterName}` : "Recreate with my character"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Opens the agent with this post, its breakdown and your character. It plans first and asks before spending credits.
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => onCopy(post)}>
                    <Copy className="size-4" />
                    Copy brief
                  </Button>
                  {post.url && (
                    <Button variant="outline" size="sm" className="flex-1" asChild>
                      <a href={post.url} target="_blank" rel="noreferrer noopener">
                        <ArrowSquareOut className="size-4" />
                        Original
                      </a>
                    </Button>
                  )}
                </div>
              </div>

              {labels.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Why it works</h3>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
                    {labels.map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-muted-foreground">{LABEL_NAMES[k]}</dt>
                        <dd className="min-w-0">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}

              {post.caption && (
                <section className="flex flex-col gap-1.5">
                  <h3 className="text-sm font-semibold">Caption</h3>
                  <p className="whitespace-pre-line text-sm text-muted-foreground">{post.caption}</p>
                </section>
              )}

              {post.insight?.transcript && (
                <section className="flex flex-col gap-1.5">
                  <h3 className="text-sm font-semibold">What is said</h3>
                  <p className="text-sm text-muted-foreground">{post.insight.transcript}</p>
                </section>
              )}

              {post.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {post.tags.map((t) => (
                    <Badge key={t} variant="outline">{t}</Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
