"use client"

import * as React from "react"
import Link from "next/link"
import { Gift, HandCoins } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"
import { REFERRAL_SIGNUP_BONUS_CREDITS, REFERRAL_YEARLY_LIMIT } from "@/lib/referrals/shared"

export type AffiliateSettingsPanelProps = {
  variant?: "page" | "modal"
  onCloseModal?: () => void
}

export function AffiliateSettingsPanel({
  variant = "modal",
  onCloseModal,
}: AffiliateSettingsPanelProps) {
  const isModal = variant === "modal"
  const [isEnrolled, setIsEnrolled] = React.useState<boolean | null>(null)

  React.useEffect(() => {
    void (async () => {
      const supabase = createClient()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) {
        setIsEnrolled(false)
        return
      }
      const { data } = await supabase
        .from("affiliates")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle()
      setIsEnrolled(Boolean(data))
    })()
  }, [])

  const affiliateLabel =
    isEnrolled === null
      ? "Affiliate program"
      : isEnrolled
        ? "Open affiliate dashboard"
        : "Apply to be an affiliate"

  const cardClassName = cn(
    "rounded-2xl border border-border/60 bg-muted/20 p-5 sm:p-6",
    isModal && "bg-muted/30"
  )

  return (
    <div className={cn("w-full min-w-0 space-y-4", isModal && "min-w-0")}>
      <div className={cardClassName}>
        <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary shadow-s">
          <Gift className="size-5" weight="fill" />
        </div>
        <h3 className="text-lg font-semibold tracking-tight text-foreground">
          Earn credits for every friend you invite
        </h3>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">
          When a friend you invite buys credits or a plan, you get the same amount of credits, free. They also
          start with {REFERRAL_SIGNUP_BONUS_CREDITS} free credits. Up to {REFERRAL_YEARLY_LIMIT} friends a year.
        </p>
        <Button asChild className={cn("mt-5", isModal && "rounded-full")}>
          <Link href="/referrals" onClick={() => onCloseModal?.()}>
            Get your invite link
          </Link>
        </Button>
      </div>
      <div className={cardClassName}>
        <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary shadow-s">
          <HandCoins className="size-5" weight="regular" />
        </div>
        <h3 className="text-lg font-semibold tracking-tight text-foreground">
          Run a community? Earn cash
        </h3>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">
          Affiliates earn 20% commission on subscriptions they bring in, for 12 months each.
          Applications are reviewed by hand.
        </p>
        <Button asChild variant="secondary" className={cn("mt-5", isModal && "rounded-full")}>
          <Link href="/affiliate" onClick={() => onCloseModal?.()}>
            {affiliateLabel}
          </Link>
        </Button>
      </div>
    </div>
  )
}
