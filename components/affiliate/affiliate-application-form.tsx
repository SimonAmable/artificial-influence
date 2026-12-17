"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Check, X } from "@phosphor-icons/react"

import { AffiliateAgreementMarkdown } from "@/components/affiliate/affiliate-agreement-markdown"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { AFFILIATE_AUDIENCE_SIZES, AFFILIATE_PLATFORMS } from "@/lib/affiliate/application"
import { validateAffiliateCodeFormat } from "@/lib/affiliate/utils"

type CodeCheck = "idle" | "checking" | "available" | "taken" | "invalid"

export function AffiliateApplicationForm({
  agreementText,
  defaultEmail,
  defaultName,
  rejectedNote,
}: {
  agreementText: string
  defaultEmail: string
  defaultName: string
  rejectedNote?: string | null
}) {
  const router = useRouter()
  const [fullName, setFullName] = React.useState(defaultName)
  const [contactEmail, setContactEmail] = React.useState(defaultEmail)
  const [primaryPlatform, setPrimaryPlatform] = React.useState("")
  const [links, setLinks] = React.useState<string[]>([""])
  const [audienceSize, setAudienceSize] = React.useState("")
  const [promotionPlan, setPromotionPlan] = React.useState("")
  const [code, setCode] = React.useState("")
  const [codeCheck, setCodeCheck] = React.useState<CodeCheck>("idle")
  const [agreed, setAgreed] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    const trimmed = code.trim()
    if (!trimmed) {
      setCodeCheck("idle")
      return
    }
    if (!validateAffiliateCodeFormat(trimmed)) {
      setCodeCheck("invalid")
      return
    }
    setCodeCheck("checking")
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/affiliate/check-code?code=${encodeURIComponent(trimmed)}`)
        const data = (await response.json()) as { available?: boolean }
        setCodeCheck(data.available ? "available" : "taken")
      } catch {
        setCodeCheck("idle")
      }
    }, 400)
    return () => window.clearTimeout(timer)
  }, [code])

  const canSubmit = agreed && codeCheck === "available" && !submitting

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      const response = await fetch("/api/affiliate/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          contactEmail,
          primaryPlatform,
          communityLinks: links,
          audienceSize,
          promotionPlan,
          requestedCode: code,
          agreed,
        }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) {
        setError(data.error ?? "Could not send your application")
        return
      }
      router.refresh()
    } catch {
      setError("Something went wrong. Try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {rejectedNote !== undefined ? (
        <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
          Your last application wasn&apos;t approved
          {rejectedNote ? `: ${rejectedNote}` : "."} You can update it and apply again.
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="affiliate-name">Name</Label>
          <Input id="affiliate-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="affiliate-email">Contact email</Label>
          <Input
            id="affiliate-email"
            type="email"
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label>Main platform</Label>
          <Select value={primaryPlatform} onValueChange={setPrimaryPlatform}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Choose one" />
            </SelectTrigger>
            <SelectContent>
              {AFFILIATE_PLATFORMS.map((platform) => (
                <SelectItem key={platform} value={platform}>
                  {platform}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Audience size</Label>
          <Select value={audienceSize} onValueChange={setAudienceSize}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Followers or members" />
            </SelectTrigger>
            <SelectContent>
              {AFFILIATE_AUDIENCE_SIZES.map((size) => (
                <SelectItem key={size} value={size}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-2">
        <Label>Links to your community or profiles</Label>
        <div className="space-y-2">
          {links.map((link, index) => (
            <div key={index} className="flex gap-2">
              <Input
                value={link}
                placeholder="discord.gg/yourserver or instagram.com/you"
                onChange={(e) =>
                  setLinks((current) => current.map((value, i) => (i === index ? e.target.value : value)))
                }
              />
              {links.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Remove link"
                  onClick={() => setLinks((current) => current.filter((_, i) => i !== index))}
                >
                  <X className="size-4" />
                </Button>
              ) : null}
            </div>
          ))}
        </div>
        {links.length < 5 ? (
          <Button type="button" variant="link" className="h-auto px-0" onClick={() => setLinks((current) => [...current, ""])}>
            Add another link
          </Button>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="affiliate-plan">How would you share it?</Label>
        <Textarea
          id="affiliate-plan"
          value={promotionPlan}
          onChange={(e) => setPromotionPlan(e.target.value)}
          placeholder="Who your audience is, and where and how you'd talk about the product."
          rows={4}
          maxLength={2000}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="affiliate-code">Your affiliate code</Label>
        <div className="relative">
          <Input
            id="affiliate-code"
            autoComplete="off"
            placeholder="e.g. mybrand"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="pr-10 font-mono"
            maxLength={20}
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2">
            {codeCheck === "checking" ? (
              <span className="text-xs text-muted-foreground">…</span>
            ) : codeCheck === "available" ? (
              <Check className="size-4 text-green-600 dark:text-green-400" />
            ) : codeCheck === "taken" || codeCheck === "invalid" ? (
              <X className="size-4 text-destructive" />
            ) : null}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {codeCheck === "taken"
            ? "That code is taken."
            : codeCheck === "invalid"
              ? "Use 4–20 letters or numbers."
              : "4–20 letters or numbers. Your link will be ?ref=yourcode, and it can't be changed later."}
        </p>
      </div>

      <div className="space-y-3">
        <div className="max-h-64 overflow-y-auto rounded-xl border border-border bg-muted/30 p-4">
          <AffiliateAgreementMarkdown source={agreementText} />
        </div>
        <label className="flex cursor-pointer items-start gap-3">
          <Checkbox checked={agreed} onCheckedChange={(value) => setAgreed(value === true)} className="mt-0.5" />
          <span className="text-sm leading-snug">
            I have read and agree to the Affiliate Program Agreement above.
          </span>
        </label>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <Button type="submit" disabled={!canSubmit} className="w-full rounded-full sm:w-auto">
        {submitting ? "Sending…" : "Send application"}
      </Button>
    </form>
  )
}
