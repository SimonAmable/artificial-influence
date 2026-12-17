"use client"

import * as React from "react"
import Link from "next/link"
import { Check, CircleNotch, Plus, User, UserCircleMinus } from "@phosphor-icons/react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { influencerModeHref } from "@/lib/ai-influencer/modes"
import {
  getCharacterDisplayName,
  type DashboardCharacterItem,
} from "@/lib/guides/character-mention"
import { cn } from "@/lib/utils"

const CREATE_CHARACTER_HREF = influencerModeHref("direct")

type CharacterChipProps = {
  characters: DashboardCharacterItem[]
  character: DashboardCharacterItem | null
  loading?: boolean
  disabled?: boolean
  onSelect: (character: DashboardCharacterItem | null) => void
  /** Pill styling, so the chip matches the row it sits in. */
  className?: string
  side?: "top" | "bottom"
}

function Avatar({ src, alt, className }: { src?: string | null; alt: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground",
        className
      )}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed storage URLs, no optimizer
        <img src={src} alt={alt} className="size-full object-cover" />
      ) : (
        <User className="size-3.5" weight="bold" />
      )}
    </span>
  )
}

/**
 * Prompt-bar chip showing the active character, with a picker. The selection is
 * a reference image sent with each generation or agent message.
 */
export function CharacterChip({
  characters,
  character,
  loading = false,
  disabled = false,
  onSelect,
  className,
  side = "top",
}: CharacterChipProps) {
  const [open, setOpen] = React.useState(false)
  const label = character ? getCharacterDisplayName(character) : "Character"

  const choose = (next: DashboardCharacterItem | null) => {
    onSelect(next)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={character ? `Character: ${label}. Change character` : "Choose a character"}
          className={cn(
            "inline-flex items-center gap-1.5 pl-1 font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
            !character && "text-muted-foreground",
            className
          )}
        >
          {loading ? (
            <span className="inline-flex size-6 items-center justify-center">
              <CircleNotch className="size-3.5 animate-spin" />
            </span>
          ) : (
            <Avatar
              src={character?.url}
              alt={label}
              className={cn("size-6", character && "ring-1 ring-border")}
            />
          )}
          <span className="max-w-[8rem] truncate">{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side={side} className="w-64 p-1.5">
        <p className="px-2 pb-1.5 pt-1 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
          Your characters
        </p>
        <div className="max-h-72 overflow-y-auto">
          {characters.length === 0 && !loading ? (
            <p className="px-2 py-2 text-xs text-muted-foreground">
              No characters yet. Create one to keep every generation on-model.
            </p>
          ) : null}
          {characters.map((item) => {
            const name = getCharacterDisplayName(item)
            const selected = character?.id === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => choose(item)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-accent",
                  selected && "bg-accent/60"
                )}
              >
                <Avatar src={item.url} alt={name} className="size-8" />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {selected ? <Check className="size-4 shrink-0" weight="bold" /> : null}
              </button>
            )
          })}
        </div>
        <div className="mt-1 border-t border-border/70 pt-1">
          {character ? (
            <button
              type="button"
              onClick={() => choose(null)}
              className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <UserCircleMinus className="size-4" />
              No character
            </button>
          ) : null}
          <Link
            href={CREATE_CHARACTER_HREF}
            className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Plus className="size-4" />
            Create character
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  )
}
