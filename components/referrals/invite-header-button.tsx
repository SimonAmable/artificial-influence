"use client"

import * as React from "react"
import { Gift } from "@phosphor-icons/react"

import { HeaderIconButton, HeaderPillButton } from "@/components/app/header-controls"
import { InvitePanel } from "@/components/referrals/invite-panel"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useReferralOverview } from "@/hooks/use-referral-overview"

/** Header entry to the invite program: gift icon on small screens, labelled pill on desktop. */
export function InviteHeaderButton() {
  const [open, setOpen] = React.useState(false)
  const [isDesktop, setIsDesktop] = React.useState(false)
  const { overview, error, load } = useReferralOverview()

  React.useEffect(() => {
    const query = window.matchMedia("(min-width: 768px)")
    const sync = () => setIsDesktop(query.matches)
    sync()
    query.addEventListener("change", sync)
    return () => query.removeEventListener("change", sync)
  }, [])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) void load()
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        {isDesktop ? (
          <HeaderPillButton type="button" className="inline-flex shrink-0 items-center gap-1.5">
            <Gift className="size-4 text-primary" weight="fill" />
            Get free credits
          </HeaderPillButton>
        ) : (
          <HeaderIconButton type="button" aria-label="Get free credits">
            <Gift className="size-[1.1rem] text-primary" weight="fill" />
          </HeaderIconButton>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden p-4"
      >
        <InvitePanel overview={overview} error={error} onNavigate={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}
