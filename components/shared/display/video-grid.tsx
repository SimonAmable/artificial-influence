"use client"

import {studioModel} from "@/lib/studio-modes"
import * as React from "react"
import { cn } from "@/lib/utils"
import { Slider } from "@/components/ui/slider"
import {
  ArrowsClockwise,
  ArrowsOutSimple,
  Copy,
  DownloadSimple,
  FilmStrip,
  Plus,
  Trash,
  X,
} from "@phosphor-icons/react"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { formatGenjutsuModelLabel } from "@/lib/video/genjutsu/constants"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { FullscreenMediaViewer, type FullscreenMediaViewerAction } from "./fullscreen-media-viewer"
import { copyMediaToClipboard, downloadMediaFile } from "./media-viewer-utils"

/** Row shape for completed videos (API + optimistic). */
export interface VideoHistoryItem {
  id?: string
  url: string
  model: string | null
  prompt?: string | null
  tool?: string | null
  createdAt?: string | null
  /** Client-only fallback when createdAt is missing */
  timestamp?: number
  parameters?: Record<string, unknown>
  referenceImageUrls?: string[]
}

export type VideoGridSwapPreviewStatus = "pending" | "ready" | "failed"

export type VideoGridItem =
  | { type: "generating"; id: string; model?: string | null; prompt?: string | null }
  | { type: "failed"; id: string; model?: string | null; prompt?: string | null; error?: string | null }
  | { type: "video"; data: VideoHistoryItem }
  | {
      type: "swap-preview"
      id: string
      status: VideoGridSwapPreviewStatus
      beforeUrl?: string | null
      afterUrl?: string | null
      model?: string | null
      tool?: string | null
      prompt?: string | null
      error?: string | null
      /** Credits already charged (or about to charge) for the swap still. */
      swapCredits?: number | null
      /** Credits that will be charged if the user continues to motion video. */
      videoCredits?: number | null
    }

/** Legacy shape for backward compatibility. */
interface LegacyGeneratedVideo {
  url: string
  model: string
  timestamp: number
  parameters: Record<string, unknown>
}

interface VideoGridProps {
  /** When set, takes precedence over `videos` / `isGenerating`. */
  items?: VideoGridItem[]
  videos?: LegacyGeneratedVideo[]
  isGenerating?: boolean
  isLoadingSkeleton?: boolean
  className?: string
  /**
   * When true, native playback controls only appear while the pointer hovers the tile.
   * Coarse pointer / no-hover devices keep controls always available.
   */
  showNativeControlsOnHoverOnly?: boolean
  initialColumnCount?: number
  onUseVideoAsReference?: (videoUrl: string, index: number) => void
  onSaveVideoAsAsset?: (videoUrl: string, index: number) => void
  onDelete?: (id: string, videoUrl: string, index: number) => void | Promise<void>
  onSwapPreviewContinue?: (id: string) => void
  onSwapPreviewRetry?: (id: string) => void
  onSwapPreviewCancel?: (id: string) => void
}

function displayTime(item: VideoHistoryItem): number {
  if (item.createdAt) {
    const t = Date.parse(item.createdAt)
    if (!Number.isNaN(t)) return t
  }
  return item.timestamp ?? 0
}

function useFinePointerHoverDevice() {
  const subscribe = React.useCallback((onStoreChange: () => void) => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)")
    mq.addEventListener("change", onStoreChange)
    return () => mq.removeEventListener("change", onStoreChange)
  }, [])
  const getSnapshot = React.useCallback(
    () => window.matchMedia("(hover: hover) and (pointer: fine)").matches,
    [],
  )
  const getServerSnapshot = React.useCallback(() => false, [])
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

function VideoHistoryTile({
  item,
  index,
  showNativeControlsOnHoverOnly,
  onViewFullscreen,
  onUseVideoAsReference,
  onSaveVideoAsAsset,
}: {
  item: VideoHistoryItem
  index: number
  showNativeControlsOnHoverOnly: boolean
  onViewFullscreen: (item: VideoHistoryItem, index: number) => void
  onUseVideoAsReference?: (videoUrl: string, index: number) => void
  onSaveVideoAsAsset?: (videoUrl: string, index: number) => void
}) {
  const [hovered, setHovered] = React.useState(false)
  const finePointer = useFinePointerHoverDevice()

  const nativeControlsVisible =
    !showNativeControlsOnHoverOnly ||
    !finePointer ||
    hovered

  return (
    <div
      className="group relative isolate aspect-square w-full min-h-0 min-w-0 shrink-0 overflow-hidden rounded-lg bg-black/60"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="absolute inset-0 z-0 overflow-hidden">
        <video
          src={item.url}
          controls={nativeControlsVisible}
          className="block h-full w-full object-contain"
          playsInline
          preload="metadata"
        />
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-black/70 to-transparent p-2 pr-14 pt-2 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
        <p className="truncate text-xs font-medium text-white">{studioModel(item.model)?.name ?? formatGenjutsuModelLabel(item.model) ?? ""}</p>
        <p className="text-xs text-white/70">
          {displayTime(item) ? new Date(displayTime(item)).toLocaleString() : ""}
        </p>
      </div>

      <div className="absolute right-2 top-2 z-20 flex flex-col items-center gap-1 opacity-0 transition-opacity duration-200 group-hover:pointer-events-auto group-hover:opacity-100">
        <Button
          type="button"
          variant="secondary"
          size="icon"
          className="h-7 w-7 rounded-full border border-white/20 bg-black/55 text-white hover:bg-black/75"
          onClick={(event) => {
            event.stopPropagation()
            onViewFullscreen(item, index)
          }}
          aria-label="Fullscreen"
        >
          <ArrowsOutSimple className="size-3.5" />
        </Button>
        {onSaveVideoAsAsset && (
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="h-7 w-7 rounded-full border border-white/20 bg-black/55 text-white hover:bg-black/75"
            onClick={(event) => {
              event.stopPropagation()
              onSaveVideoAsAsset(item.url, index)
            }}
            aria-label="Save to asset library"
          >
            <Plus className="size-3.5" weight="bold" />
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          size="icon"
          className="h-7 w-7 rounded-full border border-white/20 bg-black/55 text-white hover:bg-black/75"
          onClick={(event) => {
            event.stopPropagation()
            void downloadMediaFile({ url: item.url, kind: "video" })
          }}
          aria-label="Download video"
        >
          <DownloadSimple className="size-3.5" />
        </Button>
        {onUseVideoAsReference && (
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="h-7 w-7 rounded-full border border-white/20 bg-black/55 text-white hover:bg-black/75"
            onClick={(event) => {
              event.stopPropagation()
              onUseVideoAsReference(item.url, index)
            }}
            aria-label="Use as reference video"
          >
            <FilmStrip className="size-3.5" />
          </Button>
        )}
      </div>
    </div>
  )
}

function GeneratingCell({ item }: { item: Extract<VideoGridItem, { type: "generating" | "failed" }> }) {
  return (
    <div className="relative isolate aspect-square w-full min-h-0 min-w-0 overflow-hidden rounded-lg border border-white/10 bg-zinc-900">
      {item.type === "generating" ? <div
        className="absolute inset-y-0 left-0 bg-gradient-to-r from-zinc-800 to-zinc-700"
        style={{
          width: "0%",
          animation: "fillProgress 120s linear infinite",
          boxShadow: "2px 0 8px 0 rgba(255, 255, 255, 0.4)",
        }}
      /> : null}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-zinc-800/30 via-transparent to-zinc-900/30" />
      <div className="absolute inset-x-2 bottom-2 z-10 text-left text-[10px] text-white/90 drop-shadow-md">
        <p className="truncate font-semibold">{item.type === "failed" ? "Generation failed · Credit refunded" : studioModel(item.model)?.name ?? formatGenjutsuModelLabel(item.model) ?? "Generating..."}</p>
        <p className="truncate text-white/60">{item.type === "failed" ? "Sorry for the issue. We refunded your credits so you can try again." : item.prompt ?? "Generating..."}</p>
      </div>
    </div>
  )
}

function SwapPreviewCell({
  item,
  onContinue,
  onRetry,
  onCancel,
  onViewFullscreen,
}: {
  item: Extract<VideoGridItem, { type: "swap-preview" }>
  onContinue?: (id: string) => void
  onRetry?: (id: string) => void
  onCancel?: (id: string) => void
  onViewFullscreen?: (item: Extract<VideoGridItem, { type: "swap-preview" }>) => void
}) {
  const isPending = item.status === "pending"
  const isReady = item.status === "ready"
  const isFailed = item.status === "failed"
  const canFullscreen = Boolean(item.afterUrl || item.beforeUrl)

  return (
    <div className="relative isolate flex aspect-square w-full min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-white/10 bg-zinc-900">
      {isPending ? (
        <div
          className="absolute inset-y-0 left-0 bg-gradient-to-r from-zinc-800 to-zinc-700"
          style={{
            width: "0%",
            animation: "fillProgress 60s linear infinite",
            boxShadow: "2px 0 8px 0 rgba(255, 255, 255, 0.4)",
          }}
        />
      ) : null}

      <div className="relative z-10 grid min-h-0 flex-1 grid-cols-2 gap-px bg-white/10">
        <div className="relative min-h-0 bg-zinc-950">
          {item.beforeUrl ? (
            <Image
              src={item.beforeUrl}
              alt="Scene frame"
              fill
              className="object-contain"
              unoptimized
            />
          ) : (
            <div className="flex h-full items-center justify-center px-2 text-center text-[10px] text-white/50">
              Scene frame
            </div>
          )}
          <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white/90">
            Scene
          </span>
        </div>
        <div className="relative min-h-0 bg-zinc-950">
          {item.afterUrl ? (
            <Image
              src={item.afterUrl}
              alt="Swapped character"
              fill
              className="object-contain"
              unoptimized
            />
          ) : (
            <div className="flex h-full items-center justify-center px-2 text-center text-[10px] text-white/50">
              {isPending ? "Swapping…" : "Swap result"}
            </div>
          )}
          <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-medium text-white/90">
            Swap
          </span>
        </div>
      </div>

      <div className="relative z-20 space-y-1.5 border-t border-white/10 bg-black/70 p-2">
        <div className="min-w-0 text-left text-[10px] text-white/90">
          <p className="truncate font-semibold">
            {isFailed
              ? `${item.model ?? "Swap"} failed`
              : isPending
                ? item.model ?? "Swapping…"
                : "Swap preview"}
          </p>
          <p className="truncate text-white/60">
            {isFailed
              ? item.error || "Retry the swap before making a video."
              : isPending
                ? item.prompt ?? "Extracting frame and running swap…"
                : [
                    item.swapCredits != null ? `Swap ${item.swapCredits} cr` : null,
                    item.videoCredits != null ? `Video ~${item.videoCredits} cr` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Review before continuing to motion video"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {canFullscreen ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-7 gap-1 px-2 text-[10px]"
              onClick={() => onViewFullscreen?.(item)}
            >
              <ArrowsOutSimple className="size-3" />
              Fullscreen
            </Button>
          ) : null}
          {isReady ? (
            <Button
              type="button"
              size="sm"
              className="h-7 px-2 text-[10px]"
              onClick={() => onContinue?.(item.id)}
            >
              {item.videoCredits != null ? `Continue · ${item.videoCredits} cr` : "Continue"}
            </Button>
          ) : null}
          {(isReady || isFailed) && onRetry ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 gap-1 border-white/20 bg-transparent px-2 text-[10px] text-white hover:bg-white/10"
              onClick={() => onRetry(item.id)}
            >
              <ArrowsClockwise className="size-3" />
              {item.swapCredits != null ? `Retry · ${item.swapCredits} cr` : "Retry"}
            </Button>
          ) : null}
          {onCancel ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2 text-[10px] text-white/80 hover:bg-white/10 hover:text-white"
              onClick={() => onCancel(item.id)}
              disabled={isPending}
            >
              <X className="size-3" />
              Cancel
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export function VideoGrid({
  items: itemsProp,
  videos = [],
  isGenerating = false,
  isLoadingSkeleton = false,
  className,
  showNativeControlsOnHoverOnly = false,
  initialColumnCount = 2,
  onUseVideoAsReference,
  onSaveVideoAsAsset,
  onDelete,
  onSwapPreviewContinue,
  onSwapPreviewRetry,
  onSwapPreviewCancel,
}: VideoGridProps) {
  const [columnCount, setColumnCount] = React.useState(initialColumnCount)

  React.useEffect(() => {
    const saved = window.localStorage.getItem("unican-video-column-count")
    if (saved) {
      const parsed = parseInt(saved, 10)
      if (!isNaN(parsed) && parsed >= 1 && parsed <= 4) {
        setColumnCount(parsed)
      }
    }
  }, [])

  const handleColumnCountChange = React.useCallback((value: number) => {
    setColumnCount(value)
    window.localStorage.setItem("unican-video-column-count", String(value))
  }, [])

  const [fullscreenVideo, setFullscreenVideo] = React.useState<{
    item: VideoHistoryItem
    index: number
  } | null>(null)
  const [fullscreenSwapPreview, setFullscreenSwapPreview] = React.useState<Extract<
    VideoGridItem,
    { type: "swap-preview" }
  > | null>(null)
  const [copiedVideoUrl, setCopiedVideoUrl] = React.useState<string | null>(null)
  const [deletingVideoId, setDeletingVideoId] = React.useState<string | null>(null)
  const [pendingDeleteVideo, setPendingDeleteVideo] = React.useState<{
    id: string
    url: string
    index: number
  } | null>(null)

  const items = React.useMemo((): VideoGridItem[] => {
    if (itemsProp !== undefined) {
      return itemsProp
    }
    const legacy: VideoGridItem[] = []
    if (isGenerating) {
      legacy.push({ type: "generating", id: "legacy-generating" })
    }
    for (const v of videos) {
      legacy.push({
        type: "video",
        data: {
          url: v.url,
          model: v.model,
          timestamp: v.timestamp,
          parameters: v.parameters,
        },
      })
    }
    return legacy
  }, [itemsProp, videos, isGenerating])

  const gridColsClass =
    {
      1: "grid-cols-1",
      2: "grid-cols-2",
      3: "grid-cols-3",
      4: "grid-cols-4",
    }[columnCount] || "grid-cols-3"

  const gapClass =
    {
      1: "gap-3 sm:gap-4 md:gap-6",
      2: "gap-2 sm:gap-3 md:gap-4",
      3: "gap-1.5 sm:gap-2 md:gap-3",
      4: "gap-1.5 sm:gap-2 md:gap-3",
    }[columnCount] || "gap-1.5 sm:gap-2 md:gap-3"

  const showSkeletonOnly = isLoadingSkeleton && items.length === 0

  const handleCopyVideo = React.useCallback(async (videoUrl: string) => {
    try {
      const result = await copyMediaToClipboard({ url: videoUrl, kind: "video" })
      if (result === "media") {
        toast.success("Video copied to clipboard")
      } else {
        toast.success("Video URL copied to clipboard")
      }
      setCopiedVideoUrl(videoUrl)
      window.setTimeout(() => setCopiedVideoUrl(null), 1500)
    } catch {
      toast.error("Failed to copy video")
    }
  }, [])

  const requestDeleteVideo = React.useCallback((id: string, videoUrl: string, index: number) => {
    setPendingDeleteVideo({ id, url: videoUrl, index })
  }, [])

  const confirmDeleteVideo = React.useCallback(async () => {
    if (!pendingDeleteVideo) return
    const { id, url, index } = pendingDeleteVideo
    setDeletingVideoId(id)
    try {
      await onDelete?.(id, url, index)
      setPendingDeleteVideo(null)
      setFullscreenVideo(null)
    } finally {
      setDeletingVideoId(null)
    }
  }, [onDelete, pendingDeleteVideo])

  return (
    <div className={cn("w-full h-full flex flex-col py-0", className)}>
      <style
        dangerouslySetInnerHTML={{
          __html: `@keyframes fillProgress { 0% { width: 0%; } 100% { width: 100%; } }`,
        }}
      />
      <div className="p-3 sm:p-4 pb-3 sm:pb-4">
        <div className="flex w-full items-center justify-end gap-3 sm:gap-4">
          <label className="whitespace-nowrap text-xs font-medium text-foreground sm:text-sm">
            Columns: <span className="text-primary">{columnCount}</span>
          </label>
          <Slider
            value={[columnCount]}
            onValueChange={(value) => handleColumnCountChange(value[0])}
            min={1}
            max={4}
            step={1}
            className="w-24 sm:w-32"
          />
        </div>
      </div>

      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto p-0 pt-0",
          "[&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]",
        )}
      >
        <div
          className={cn(
            "grid w-full auto-rows-auto content-start items-start justify-items-stretch p-2",
            gridColsClass,
            gapClass,
          )}
        >
          {showSkeletonOnly &&
            Array.from({ length: 9 }).map((_, index) => (
              <div
                key={`skeleton-${index}`}
                className="aspect-square w-full min-h-0 min-w-0 shrink-0 animate-pulse rounded-lg bg-muted/30"
              />
            ))}

          {!showSkeletonOnly &&
            items.map((item, index) => {
              if (item.type === "generating" || item.type === "failed") {
                return (
                  <div key={item.id} className="min-w-0 shrink-0">
                    <GeneratingCell item={item} />
                  </div>
                )
              }

              if (item.type === "swap-preview") {
                return (
                  <div key={item.id} className="min-w-0 shrink-0">
                    <SwapPreviewCell
                      item={item}
                      onContinue={onSwapPreviewContinue}
                      onRetry={onSwapPreviewRetry}
                      onCancel={onSwapPreviewCancel}
                      onViewFullscreen={(preview) => {
                        setFullscreenVideo(null)
                        setFullscreenSwapPreview(preview)
                      }}
                    />
                  </div>
                )
              }

              return (
                <div
                  key={item.data.id ?? `video-${item.data.url}-${displayTime(item.data)}`}
                  className="min-w-0 shrink-0"
                >
                  <VideoHistoryTile
                    item={item.data}
                    index={index}
                    showNativeControlsOnHoverOnly={showNativeControlsOnHoverOnly}
                    onViewFullscreen={(video, videoIndex) => {
                      setFullscreenSwapPreview(null)
                      setFullscreenVideo({ item: video, index: videoIndex })
                    }}
                    onUseVideoAsReference={onUseVideoAsReference}
                    onSaveVideoAsAsset={onSaveVideoAsAsset}
                  />
                </div>
              )
            })}
        </div>
      </div>

      {fullscreenSwapPreview && (fullscreenSwapPreview.afterUrl || fullscreenSwapPreview.beforeUrl) ? (
        <FullscreenMediaViewer
          kind="image"
          url={(fullscreenSwapPreview.afterUrl || fullscreenSwapPreview.beforeUrl)!}
          title={`${fullscreenSwapPreview.model ?? "Swap"} preview`}
          metadata={{
            id: fullscreenSwapPreview.id,
            model: fullscreenSwapPreview.model ?? "Swap",
            prompt: fullscreenSwapPreview.prompt ?? null,
            tool: fullscreenSwapPreview.tool ?? "character_swap",
            type: "image",
          }}
          referenceImages={[
            ...(fullscreenSwapPreview.beforeUrl
              ? [{ imageUrl: fullscreenSwapPreview.beforeUrl }]
              : []),
            ...(fullscreenSwapPreview.afterUrl &&
            fullscreenSwapPreview.afterUrl !== fullscreenSwapPreview.beforeUrl
              ? [{ imageUrl: fullscreenSwapPreview.afterUrl }]
              : []),
          ]}
          onClose={() => setFullscreenSwapPreview(null)}
          actions={({ url }): FullscreenMediaViewerAction[] => [
            {
              id: "download",
              label: "Download",
              icon: <DownloadSimple className="size-4" />,
              onClick: () => void downloadMediaFile({ url, kind: "image" }),
            },
          ]}
        />
      ) : null}

      {fullscreenVideo && (
        <FullscreenMediaViewer
          kind="video"
          url={fullscreenVideo.item.url}
          metadata={{
            id: fullscreenVideo.item.id,
            model: fullscreenVideo.item.model ?? null,
            prompt: fullscreenVideo.item.prompt ?? null,
            tool: fullscreenVideo.item.tool ?? null,
            type: "video",
            createdAt: fullscreenVideo.item.createdAt ?? null,
          }}
          referenceImages={(fullscreenVideo.item.referenceImageUrls ?? []).map((imageUrl) => ({ imageUrl }))}
          copiedUrl={copiedVideoUrl}
          onClose={() => setFullscreenVideo(null)}
          actions={({ url }): FullscreenMediaViewerAction[] => {
            const actions: FullscreenMediaViewerAction[] = [
              {
                id: "download",
                label: "Download",
                icon: <DownloadSimple className="size-4" />,
                onClick: () => void downloadMediaFile({ url, kind: "video" }),
              },
              {
                id: "copy",
                label: "Copy",
                icon: <Copy className="size-4" />,
                onClick: () => void handleCopyVideo(url),
              },
            ]

            if (onSaveVideoAsAsset) {
              actions.push({
                id: "save-to-assets",
                label: "Save to Assets",
                icon: <Plus className="size-4" weight="bold" />,
                onClick: () => onSaveVideoAsAsset(url, fullscreenVideo.index),
              })
            }

            if (onUseVideoAsReference) {
              actions.push({
                id: "use-as-reference",
                label: "Edit Video",
                icon: <FilmStrip className="size-4" />,
                onClick: () => onUseVideoAsReference(url, fullscreenVideo.index),
              })
            }

            if (onDelete && fullscreenVideo.item.id) {
              actions.push({
                id: "delete",
                label: deletingVideoId === fullscreenVideo.item.id ? "Deleting..." : "Delete",
                icon: <Trash className="size-4" />,
                destructive: true,
                disabled: deletingVideoId === fullscreenVideo.item.id,
                onClick: () => {
                  requestDeleteVideo(fullscreenVideo.item.id!, url, fullscreenVideo.index)
                },
              })
            }

            return actions
          }}
        />
      )}

      <AlertDialog
        open={pendingDeleteVideo !== null}
        onOpenChange={(open) => {
          if (!open && !deletingVideoId) {
            setPendingDeleteVideo(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this video?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the generation from your history and deletes its stored file. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(deletingVideoId)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={Boolean(deletingVideoId)}
              onClick={(event) => {
                event.preventDefault()
                void confirmDeleteVideo()
              }}
            >
              {deletingVideoId ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
