"use client"

import Link from "next/link"
import { Gift, LinkSimple, ShoppingBag, UsersThree } from "@phosphor-icons/react"

import {
  InviteLinkRow,
  InviteProgress,
  InviteRefundNote,
  InviteRulesText,
} from "@/components/referrals/invite-panel"
import { Button } from "@/components/ui/button"
import { useReferralOverview } from "@/hooks/use-referral-overview"
import {
  REFERRAL_EXAMPLE_CREDITS,
  REFERRAL_SIGNUP_BONUS_CREDITS,
  REFERRAL_HOLD_DAYS,
  REFERRAL_STATUS_LABELS,
  REFERRAL_YEARLY_LIMIT,
  formatCreditsAsDollars,
  type ReferralFriend,
} from "@/lib/referrals/shared"
import { cn } from "@/lib/utils"

const STEPS = [
  { icon: LinkSimple, title: "Share your link", body: "Send it to creators and friends who'd use the tools." },
  {
    icon: Gift,
    title: "They start free",
    body: `They get ${REFERRAL_SIGNUP_BONUS_CREDITS} free credits (${formatCreditsAsDollars(REFERRAL_SIGNUP_BONUS_CREDITS)}) when they sign up with your link.`,
  },
  {
    icon: ShoppingBag,
    title: "You earn what they buy",
    body: `They buy ${REFERRAL_EXAMPLE_CREDITS.toLocaleString()} credits, you get ${REFERRAL_EXAMPLE_CREDITS.toLocaleString()} free (${formatCreditsAsDollars(REFERRAL_EXAMPLE_CREDITS)}), ${REFERRAL_HOLD_DAYS} days after their purchase.`,
  },
]

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

function FriendRow({ friend }: { friend: ReferralFriend }) {
  const reward =
    friend.status === "granted" || friend.status === "pending"
      ? `${friend.rewardCredits.toLocaleString()} credits (${formatCreditsAsDollars(friend.rewardCredits)})`
      : "—"
  return (
    <li className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-foreground">{friend.name}</p>
        <p className="text-xs text-muted-foreground">Joined {formatDate(friend.joinedAt)}</p>
      </div>
      <div className="text-left sm:text-right">
        <p
          className={cn(
            "text-sm",
            friend.status === "granted" ? "text-primary" : "text-muted-foreground",
          )}
        >
          {REFERRAL_STATUS_LABELS[friend.status]}
          {friend.status === "pending" && friend.availableAt ? ` until ${formatDate(friend.availableAt)}` : ""}
        </p>
        <p className="text-xs text-muted-foreground">{reward}</p>
      </div>
    </li>
  )
}

export function ReferralsPage() {
  const { overview, error, loading } = useReferralOverview({ auto: true })

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-20 sm:pt-24">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">Earn free credits</h1>
        <InviteRulesText className="max-w-xl text-base" />
      </div>

      <section className="mt-8 space-y-5 rounded-2xl border border-border bg-card/60 p-5 sm:p-6">
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <InviteLinkRow inviteUrl={overview?.inviteUrl ?? null} />
        <InviteProgress overview={overview} />
        <InviteRefundNote />
      </section>

      <section className="mt-8 grid gap-3 sm:grid-cols-3">
        {STEPS.map(({ icon: Icon, title, body }, index) => (
          <div key={title} className="rounded-2xl border border-border/70 bg-muted/20 p-4">
            <div className="mb-3 flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Icon className="size-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">
              {index + 1}. {title}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{body}</p>
          </div>
        ))}
      </section>

      <section className="mt-8">
        <h2 className="mb-3 text-lg font-semibold text-foreground">Your referrals</h2>
        <div className="overflow-hidden rounded-2xl border border-border">
          {loading && !overview ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">Loading…</p>
          ) : overview && overview.friends.length > 0 ? (
            <ul className="divide-y divide-border">
              {overview.friends.map((friend) => (
                <FriendRow key={friend.id} friend={friend} />
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-sm text-muted-foreground">
              No one has joined with your link yet. Friends show up here as soon as they sign up.
            </p>
          )}
        </div>
      </section>

      <section className="mt-8 space-y-2 text-sm text-muted-foreground">
        <h2 className="text-lg font-semibold text-foreground">Rules</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Your friend gets {REFERRAL_SIGNUP_BONUS_CREDITS} free credits when they sign up through your link.
          </li>
          <li>Only a friend&apos;s first purchase counts: a credit pack, or the first payment of a plan.</li>
          <li>You get the credits that purchase gives them, for up to {REFERRAL_YEARLY_LIMIT} friends each calendar year.</li>
          <li>Your reward is held for {REFERRAL_HOLD_DAYS} days and is cancelled if the purchase is refunded.</li>
          <li>Friends must be new accounts that sign up through your link. You can&apos;t refer yourself.</li>
          <li>Credits never expire. 1 credit = 1¢.</li>
        </ul>
      </section>

      <section className="mt-10 flex flex-col items-start gap-4 rounded-2xl border border-border bg-muted/20 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <UsersThree className="size-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">Run a community?</p>
            <p className="text-sm text-muted-foreground">
              Affiliates earn cash commission instead of credits. Tell us about your audience.
            </p>
          </div>
        </div>
        <Button asChild variant="secondary" className="shrink-0 rounded-full">
          <Link href="/affiliate">Apply to be an affiliate</Link>
        </Button>
      </section>
    </div>
  )
}
