"use client"

import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { takedownCategories } from "@/lib/support/takedown-categories"

export function TakedownForm() {
  const [submitting, setSubmitting] = useState(false)
  const [reportId, setReportId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setSubmitting(true)
    setError(null)
    try {
      const response = await fetch("/api/support/takedown", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      })
      const data = await response.json()
      if (!response.ok || typeof data.reportId !== "string") throw new Error(data.error)
      setReportId(data.reportId)
    } catch (failure) {
      setError(failure instanceof Error && failure.message
        ? failure.message
        : "We couldn’t send your report. Try again or contact support by email.")
    } finally {
      setSubmitting(false)
    }
  }

  if (reportId) {
    return (
      <div role="status" className="space-y-2 rounded-lg border border-border bg-card p-5">
        <p className="font-medium">Report received</p>
        <p className="text-sm text-muted-foreground">We’ll review the report and use your email if we need to follow up.</p>
        <p className="break-all text-sm text-muted-foreground">Reference {reportId}</p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-5 rounded-lg border border-border bg-card p-5">
      <div className="space-y-2">
        <Label htmlFor="report-email">Your reply email</Label>
        <Input id="report-email" name="email" type="email" autoComplete="email" maxLength={254} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="report-reference">Content link or ID</Label>
        <Input id="report-reference" name="reference" minLength={3} maxLength={1024} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="report-category">Reason for the report</Label>
        <select id="report-category" name="category" required defaultValue="" className="block min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring">
          <option value="" disabled>Select a reason</option>
          {Object.entries(takedownCategories).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="report-details">What happened?</Label>
        <Textarea id="report-details" name="details" minLength={15} maxLength={2000} rows={5} required aria-describedby="report-help" />
        <p id="report-help" className="text-xs text-muted-foreground">Describe the issue. Keep personal details, passwords, and explicit images out of the report.</p>
      </div>
      <div hidden aria-hidden="true"><input name="website" type="text" tabIndex={-1} autoComplete="off" /></div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={submitting}>{submitting ? "Sending report…" : "Send report"}</Button>
    </form>
  )
}
