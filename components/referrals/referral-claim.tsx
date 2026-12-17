"use client"

import * as React from "react"
import { toast } from "sonner"

import { getStoredAffiliateRef } from "@/hooks/use-affiliate-ref"
import { REFERRAL_INVITE_COOKIE, REFERRAL_SIGNUP_BONUS_CREDITS } from "@/lib/referrals/shared"
import { createClient } from "@/lib/supabase/client"

const AFFILIATE_SAVED_KEY = "ai_affiliate_ref_saved"

function hasInviteCookie(): boolean {
  return document.cookie.split(";").some((part) => part.trim().startsWith(`${REFERRAL_INVITE_COOKIE}=`))
}

/**
 * Once a visitor who came through an invite link (or an affiliate ?ref= link) is signed in,
 * links their account to whoever sent them. Does nothing for everyone else.
 */
export function ReferralClaim() {
  const sentFor = React.useRef<string | null>(null)

  React.useEffect(() => {
    const supabase = createClient()

    const claim = async (userId: string | undefined) => {
      if (!userId || sentFor.current === userId) return
      const affiliateCode = getStoredAffiliateRef()
      let affiliatePending = false
      try {
        affiliatePending = Boolean(affiliateCode) && localStorage.getItem(AFFILIATE_SAVED_KEY) !== userId
      } catch {
        affiliatePending = false
      }
      if (!hasInviteCookie() && !affiliatePending) return

      sentFor.current = userId
      try {
        const response = await fetch("/api/referrals/claim", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ affiliateCode: affiliatePending ? affiliateCode : undefined }),
        })
        const result = response.ok ? ((await response.json()) as { invite?: string | null }) : null
        if (result?.invite === "claimed") {
          window.dispatchEvent(new Event("credits-updated"))
          toast.success(`You got ${REFERRAL_SIGNUP_BONUS_CREDITS} free credits from your friend's invite`)
        }
        if (response.ok && affiliatePending) {
          try {
            localStorage.setItem(AFFILIATE_SAVED_KEY, userId)
          } catch {
            // storage blocked
          }
        }
      } catch {
        sentFor.current = null
      }
    }

    void supabase.auth.getUser().then(({ data }) => claim(data.user?.id))
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      void claim(session?.user?.id)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return null
}
