import type { Metadata } from "next"
import Link from "next/link"

import { currentProduct } from "@/lib/product/current"

const supportEmail = "support@synthetichumanlabs.com"
const linkClass = "font-medium text-primary underline underline-offset-4"

export const metadata: Metadata = { title: "Support" }

export default function SupportPage() {
  const isPresence = currentProduct.id === "presence-studio"

  return (
    <main className="mx-auto max-w-3xl space-y-9 px-6 py-20 text-foreground">
      <header className="space-y-3">
        <p className="text-sm font-medium text-muted-foreground">{currentProduct.name}</p>
        <h1 className="text-4xl font-semibold tracking-tight">Support</h1>
        <p className="text-muted-foreground">Get help with your account, your workspace, or a payment.</p>
      </header>

      {isPresence && (
        <section className="space-y-3" aria-labelledby="fanvue-setup">
          <h2 className="text-xl font-semibold" id="fanvue-setup">Get started with Fanvue</h2>
          <ol className="list-decimal space-y-2 pl-6 text-muted-foreground">
            <li>Open <Link href="/login" className={linkClass}>Sign in</Link> and select Sign in with Fanvue.</li>
            <li>In Content, select Connect Fanvue and approve the permissions for your vault and publishing.</li>
            <li>Choose an image or video in Content to send it to your vault or add it to a post.</li>
          </ol>
          <Link href="/guides/publish-to-fanvue" className={linkClass}>Read the Fanvue publishing guide</Link>
        </section>
      )}

      <section className="space-y-3" aria-labelledby="contact-support">
        <h2 className="text-xl font-semibold" id="contact-support">Contact support</h2>
        <p className="text-muted-foreground">
          Email <a className={linkClass} href={`mailto:${supportEmail}`}>{supportEmail}</a> and include the page or
          tool you were using and what happened. For a Fanvue payment, include the invoice reference.
          Keep passwords, payment card details, and access tokens private.
        </p>
        <p className="text-muted-foreground">
          To report a security issue privately, <a className={linkClass} href={`mailto:${supportEmail}?subject=Security%20report`}>email a security report</a>.
        </p>
        <p className="text-muted-foreground">
          For account or data removal, see <Link className={linkClass} href="/delete-account">Delete your account</Link>.
        </p>
      </section>

      {isPresence && (
        <section className="space-y-3" aria-labelledby="content-safety">
          <h2 className="text-xl font-semibold" id="content-safety">Content safety and takedowns</h2>
          <p className="text-muted-foreground">
            <Link href="/support/takedown" className={linkClass}>Report content or request a takedown</Link> for unauthorized
            use of a person’s likeness, non-consensual intimate content, a minor safety concern, or another rights or safety issue.
          </p>
        </section>
      )}
    </main>
  )
}
