"use client"

import { Dialog as DialogPrimitive } from "radix-ui"
import { XIcon } from "@phosphor-icons/react"
import { PricingSection } from "@/components/landing/pricing-section"
import { Button } from "@/components/ui/button"
import { Dialog, DialogOverlay, DialogPortal } from "@/components/ui/dialog"
import type { PricingPlansModalTab } from "@/lib/pricing-upsell"
import { isPresenceProduct } from "@/lib/product/require-presence"

type PricingPlansDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialTab?: PricingPlansModalTab
}

export function PricingPlansDialog({
  open,
  onOpenChange,
  initialTab,
}: PricingPlansDialogProps) {
  const isPresence = isPresenceProduct()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        <DialogOverlay className="bg-background/80 supports-backdrop-filter:backdrop-blur-md" />
        <DialogPrimitive.Content
          className="fixed inset-0 z-50 flex h-dvh w-screen flex-col bg-background outline-none"
        >
          <DialogPrimitive.Title className="sr-only">
            {isPresence ? "Credit packs" : "Pricing plans"}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            {isPresence ? "Buy a one-time credit pack through Fanvue." : "Review subscription plans and credit packs."}
          </DialogPrimitive.Description>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="absolute top-4 right-4 z-[60] rounded-full"
            onClick={() => onOpenChange(false)}
            aria-label="Close pricing"
          >
            <XIcon className="size-4" />
          </Button>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <PricingSection
              key={open ? `open-${initialTab ?? "monthly"}` : "closed"}
              embedded
              compact
              initialTab={initialTab}
            />
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  )
}
