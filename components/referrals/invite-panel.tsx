"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowSquareOut, Check, ShareNetwork } from "@phosphor-icons/react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import {
  REFERRAL_EXAMPLE_CREDITS,
  REFERRAL_SIGNUP_BONUS_CREDITS,
  REFERRAL_HOLD_DAYS,
  REFERRAL_YEARLY_LIMIT,
  displayInviteUrl,
  formatCreditsAsDollars,
  type ReferralOverview,
} from "@/lib/referrals/shared"

export function InviteRulesText({ className }: { className?: string }) {
  return (
    <p className={cn("text-sm leading-relaxed text-muted-foreground", className)}>
      When a friend you invite buys credits or a plan,{" "}
      <span className="font-medium text-foreground">you get the same amount of credits, free</span>. They buy{" "}
      {REFERRAL_EXAMPLE_CREDITS.toLocaleString()} credits, you get {REFERRAL_EXAMPLE_CREDITS.toLocaleString()} (
      {formatCreditsAsDollars(REFERRAL_EXAMPLE_CREDITS)}). They also start with {REFERRAL_SIGNUP_BONUS_CREDITS} free
      credits. Up to {REFERRAL_YEARLY_LIMIT} friends a year.
    </p>
  )
}

export function InviteLinkRow({ inviteUrl }: { inviteUrl: string | null }) {
  const [copied, setCopied] = React.useState(false)
  const [canShare, setCanShare] = React.useState(false)

  React.useEffect(() => {
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function")
  }, [])

  const copy = async () => {
    if (!inviteUrl) return
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      toast.error("Could not copy. Select the link and copy it instead.")
    }
  }

  const share = async () => {
    if (!inviteUrl) return
    try {
      await navigator.share({
        title: "Get free credits",
        text: `Try this with me. You get ${REFERRAL_SIGNUP_BONUS_CREDITS} free credits when you sign up.`,
        url: inviteUrl,
      })
    } catch {
      // Closing the share sheet throws; nothing to do.
    }
  }

  return (
    <div className="flex items-center gap-2">
      <input
        readOnly
        aria-label="Your invite link"
        value={inviteUrl ? displayInviteUrl(inviteUrl) : "Loading…"}
        onFocus={(event) => event.currentTarget.select()}
        className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-background/60 px-3 font-mono text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <Button
        type="button"
        variant="secondary"
        className="h-9 shrink-0 rounded-lg px-3"
        disabled={!inviteUrl}
        onClick={() => void copy()}
      >
        {copied ? (
          <>
            <Check className="size-4" weight="bold" />
            Copied
          </>
        ) : (
          "Copy link"
        )}
      </Button>
      {canShare ? (
        <Button
          type="button"
          variant="secondary"
          size="icon"
          className="size-9 shrink-0 rounded-lg"
          aria-label="Share invite link"
          disabled={!inviteUrl}
          onClick={() => void share()}
        >
          <ShareNetwork className="size-4" />
        </Button>
      ) : null}
    </div>
  )
}

export function InviteProgress({ overview }: { overview: ReferralOverview | null }) {
  const used = overview?.usedThisYear ?? 0
  const limit = overview?.yearlyLimit ?? REFERRAL_YEARLY_LIMIT
  const percent = Math.min(100, Math.round((used / limit) * 100))

  return (
    <div className="space-y-2">
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
        aria-label="Friends rewarded this year"
      >
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <div className="space-y-0.5 text-sm">
        <p className="text-muted-foreground">
          <span className="font-semibold text-foreground">{used}</span> of {limit} referrals this year
        </p>
        <p className="text-muted-foreground">
          <span className="font-semibold text-foreground">
            {formatCreditsAsDollars(overview?.earnedCredits ?? 0)}
          </span>{" "}
          in credits earned
          {overview && overview.pendingCredits > 0 ? (
            <> · {formatCreditsAsDollars(overview.pendingCredits)} on hold</>
          ) : null}
        </p>
      </div>
    </div>
  )
}

export function InviteRefundNote() {
  return (
    <p className="text-xs text-muted-foreground">
      Taken back if your friend is refunded within {REFERRAL_HOLD_DAYS} days.
    </p>
  )
}

/** The compact invite card used in the header popover. */
export function InvitePanel({
  overview,
  error,
  onNavigate,
}: {
  overview: ReferralOverview | null
  error: string | null
  onNavigate?: () => void
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <h2 className="text-base font-semibold text-foreground">Earn credits for every friend</h2>
        <InviteRulesText />
      </div>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : (
        <InviteLinkRow inviteUrl={overview?.inviteUrl ?? null} />
      )}
      <InviteProgress overview={overview} />
      <InviteRefundNote />
      <div className="-mx-4 -mb-4 border-t border-border">
        <Link
          href="/referrals"
          onClick={onNavigate}
          className="flex items-center justify-between px-4 py-3 text-sm font-medium text-foreground transition-colors hover:bg-muted/50"
        >
          See all referrals
          <ArrowSquareOut className="size-4 text-muted-foreground" />
        </Link>
        <Link
          href="/affiliate"
          onClick={onNavigate}
          className="flex items-center justify-between rounded-b-2xl border-t border-border px-4 py-3 text-sm text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
        >
          Run a community? Apply to be an affiliate
          <ArrowSquareOut className="size-4" />
        </Link>
      </div>
    </div>
  )
}
