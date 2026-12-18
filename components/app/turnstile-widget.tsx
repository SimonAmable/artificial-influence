"use client"

import * as React from "react"
import Script from "next/script"

// Public by design: the site key is meant to be shipped to browsers.
// The secret key lives in Supabase (Auth > Attack Protection), never here.
const TURNSTILE_SITE_KEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "0x4AAAAAAG2SxJlkfhNNikHI"

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      theme?: "auto" | "light" | "dark"
      callback: (token: string) => void
      "expired-callback": () => void
      "error-callback": () => void
    },
  ) => string
  reset: (widgetId?: string) => void
  remove: (widgetId?: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

export type TurnstileWidgetHandle = {
  /** Clears the current token and asks for a new one. Tokens are single-use. */
  reset: () => void
}

type TurnstileWidgetProps = {
  onToken: (token: string | null) => void
}

export const TurnstileWidget = React.forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  function TurnstileWidget({ onToken }, ref) {
    const containerRef = React.useRef<HTMLDivElement>(null)
    const widgetIdRef = React.useRef<string | null>(null)
    const onTokenRef = React.useRef(onToken)
    const [scriptReady, setScriptReady] = React.useState(
      () => typeof window !== "undefined" && Boolean(window.turnstile),
    )

    React.useEffect(() => {
      onTokenRef.current = onToken
    }, [onToken])

    React.useImperativeHandle(ref, () => ({
      reset() {
        onTokenRef.current(null)
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.reset(widgetIdRef.current)
        }
      },
    }))

    React.useEffect(() => {
      if (!scriptReady || !containerRef.current || !window.turnstile) return
      if (widgetIdRef.current) return

      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        theme: "auto",
        callback: (token) => onTokenRef.current(token),
        "expired-callback": () => onTokenRef.current(null),
        "error-callback": () => onTokenRef.current(null),
      })

      return () => {
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.remove(widgetIdRef.current)
        }
        widgetIdRef.current = null
      }
    }, [scriptReady])

    return (
      <>
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onReady={() => setScriptReady(true)}
        />
        <div ref={containerRef} className="flex min-h-[65px] justify-center" />
      </>
    )
  },
)
