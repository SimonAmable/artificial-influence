import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { TakedownForm } from "@/components/support/takedown-form"
import { isPresenceProduct } from "@/lib/product/require-presence"

export const metadata: Metadata = { title: "Report content" }

export default function ReportContentPage() {
  if (!isPresenceProduct()) notFound()

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-6 py-20">
      <header className="space-y-3">
        <Link href="/support" className="text-sm text-primary underline underline-offset-4">Back to support</Link>
        <h1 className="text-4xl font-semibold tracking-tight">Report content</h1>
        <p className="text-muted-foreground">Request a takedown or tell us about unsafe or unauthorized content associated with Presence Studio. You can report it without signing in.</p>
        <p className="text-sm text-muted-foreground">We may use automated triage to prioritize reports for human review. If you see the content on Fanvue, use Fanvue’s reporting controls on the post as well.</p>
      </header>
      <TakedownForm />
    </main>
  )
}
