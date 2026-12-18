"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ArrowLeftIcon, EnvelopeSimpleIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { createClient } from "@/lib/supabase/client"
import {
  HERO_SHOWCASE_IMAGE_DURATION_MS,
  HERO_SHOWCASE_VIDEO_FALLBACK_DURATION_MS,
  getHeroShowcaseMedia,
} from "@/lib/constants/hero-showcase-media"
import { isMcpOAuthContinuationPath } from "@/lib/mcp/oauth-login-state"
import { currentProduct } from "@/lib/product/current"
import { cn } from "@/lib/utils"
import { REFERRAL_SIGNUP_BONUS_CREDITS, formatCreditsAsDollars } from "@/lib/referrals/shared"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { TurnstileWidget, type TurnstileWidgetHandle } from "@/components/app/turnstile-widget"

type AuthMode = "login" | "signup"

type ShowcaseItem = {
  id: string
  media: {
    type: "image" | "video"
    src: string
  }
}

function toShowcaseItems(): ShowcaseItem[] {
  return getHeroShowcaseMedia(currentProduct.id).map((item) => ({
    id: item.id,
    media: {
      type: item.kind,
      src: item.src,
    },
  }))
}

export function AuthForm({ defaultMode = "login" }: { defaultMode?: AuthMode }) {
  const [mode, setMode] = React.useState<AuthMode>(defaultMode)
  const [email, setEmail] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [loading, setLoading] = React.useState(false)
  const [googleLoading, setGoogleLoading] = React.useState(false)
  const [showEmailForm, setShowEmailForm] = React.useState(false)
  const [activeShowcase, setActiveShowcase] = React.useState(0)
  const [showcaseDurationsMs, setShowcaseDurationsMs] = React.useState<Record<string, number>>({})
  const [error, setError] = React.useState<string | null>(null)
  const [message, setMessage] = React.useState<string | null>(null)
  const [captchaToken, setCaptchaToken] = React.useState<string | null>(null)
  const turnstileRef = React.useRef<TurnstileWidgetHandle>(null)
  const showcaseItems = React.useMemo(() => toShowcaseItems(), [])
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const fanvueStatus = currentProduct.id === "presence-studio" ? searchParams.get("fanvue") : null
  const supabase = createClient()
  const activeItem = showcaseItems[activeShowcase]
  const activeDurationMs =
    activeItem.media.type === "video"
      ? showcaseDurationsMs[activeItem.id] ?? HERO_SHOWCASE_VIDEO_FALLBACK_DURATION_MS
      : HERO_SHOWCASE_IMAGE_DURATION_MS
  const nextPath = React.useMemo(() => {
    const requestedNext = searchParams.get("next")
    return requestedNext && requestedNext.startsWith("/") ? requestedNext : "/"
  }, [searchParams])

  const authCallbackUrl = React.useMemo(() => {
    if (typeof window === "undefined") {
      return nextPath === "/" ? "/auth/callback" : `/auth/callback?next=${encodeURIComponent(nextPath)}`
    }

    const url = new URL("/auth/callback", window.location.origin)
    if (nextPath !== "/" && !isMcpOAuthContinuationPath(nextPath)) {
      url.searchParams.set("next", nextPath)
    }
    return url.toString()
  }, [nextPath])
  const isMcpOAuthContinuation = React.useMemo(
    () => isMcpOAuthContinuationPath(nextPath),
    [nextPath],
  )

  React.useEffect(() => {
    setMode(defaultMode)
    setShowEmailForm(false)
    setError(null)
    setMessage(null)
  }, [defaultMode])

  React.useEffect(() => {
    if (activeItem.media.type !== "image") {
      return
    }

    const timeout = window.setTimeout(() => {
      setActiveShowcase((current) => (current + 1) % showcaseItems.length)
    }, activeDurationMs)

    return () => {
      window.clearTimeout(timeout)
    }
  }, [activeDurationMs, activeItem.media.type, activeShowcase, showcaseItems.length])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email || !password) {
      toast.warning("Please enter both email and password.")
      return
    }
    if (!captchaToken) {
      toast.warning("Please complete the security check first.")
      return
    }

    setLoading(true)
    setError(null)
    setMessage(null)

    const loadingToast =
      mode === "login"
        ? toast.loading("Signing you in...")
        : toast.loading("Creating your account...")

    try {
      if (mode === "signup") {
        const { error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: authCallbackUrl,
            captchaToken,
          },
        })

        if (signUpError) throw signUpError

        toast.dismiss(loadingToast)
        const successMessage = "Check your email to confirm your account."
        setMessage(successMessage)
        toast.success(successMessage)
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
          options: { captchaToken },
        })

        if (signInError) throw signInError

        toast.dismiss(loadingToast)
        toast.success("Logged in successfully.")
        if (isMcpOAuthContinuation) {
          window.location.assign(nextPath)
          return
        }

        router.push(nextPath)
        router.refresh()
      }
    } catch (err: unknown) {
      toast.dismiss(loadingToast)
      const errorMessage = err instanceof Error ? err.message : "An error occurred"
      setError(errorMessage)
      toast.error(errorMessage)
    } finally {
      // Turnstile tokens are single-use; always request a fresh one.
      turnstileRef.current?.reset()
      setLoading(false)
    }
  }

  const toggleMode = () => {
    const nextMode: AuthMode = mode === "login" ? "signup" : "login"
    const params = new URLSearchParams(searchParams.toString())

    if (nextMode === "signup") {
      params.set("mode", "signup")
    } else {
      params.delete("mode")
    }

    const queryString = params.toString()
    router.replace(queryString ? `${pathname}?${queryString}` : pathname)

    setMode(nextMode)
    setShowEmailForm(true)
    setError(null)
    setMessage(null)
  }

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true)
    setError(null)
    setMessage(null)

    try {
      const { data, error: signInError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: authCallbackUrl,
        },
      })

      if (signInError) {
        throw signInError
      }

      if (data?.url) {
        toast.info("Redirecting to Google...")
        window.location.href = data.url
      } else {
        throw new Error("No redirect URL returned from OAuth")
      }
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : "Failed to sign in with Google"
      setError(errorMessage)
      toast.error(errorMessage)
      setGoogleLoading(false)
    }
  }

  const handleBack = () => {
    if (showEmailForm) {
      setShowEmailForm(false)
      return
    }

    router.back()
  }

  return (
    <main className="min-h-svh overflow-x-hidden bg-background pt-14 text-foreground lg:h-svh">
      <div className="mx-auto grid h-full w-full max-w-[1800px] grid-cols-1 lg:grid-cols-2">
        <section className="flex items-center justify-center px-4 py-6 sm:px-6">
          <div className="flex w-full max-w-md flex-col">
            <div className="space-y-7">
              <div className="space-y-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-md bg-primary text-primary-foreground">
                  <Image
                    src={currentProduct.logo}
                    alt={`${currentProduct.name} logo`}
                    width={32}
                    height={32}
                    className={currentProduct.logoClassName ? "h-8 w-8" : "dark:invert"}
                  />
                </div>
                <div className="space-y-2">
                  <h1 className="text-3xl font-semibold tracking-tight ">
                    {mode === "login" ? "Log in" : "Sign up"}
                  </h1>
                  <p className="text-base text-muted-foreground">Sign in to continue</p>
                </div>
                {searchParams.get("invited") === "1" ? (
                  <p className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-foreground">
                    A friend invited you. You get {REFERRAL_SIGNUP_BONUS_CREDITS} free credits (
                    {formatCreditsAsDollars(REFERRAL_SIGNUP_BONUS_CREDITS)}) when you sign up.
                  </p>
                ) : null}
              </div>

              {!showEmailForm && (
                <div className="space-y-3">
                  {currentProduct.id === "presence-studio" && (
                    <Button
                      asChild
                      className="h-14 w-full justify-center rounded-xl border border-transparent bg-[#4bf169] text-base font-semibold text-black hover:bg-[#3ddc5c] dark:bg-[#4bf169] dark:text-black dark:hover:bg-[#3ddc5c]"
                    >
                      <a href={nextPath === "/pricing" ? "/api/fanvue/sign-in?next=%2Fpricing" : "/api/fanvue/sign-in"}>
                        <Image aria-hidden alt="" src="/brand_icons/fanvue_logo.png" width={20} height={20} className="mr-2 rounded-sm" />
                        Continue with Fanvue
                      </a>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    className="h-14 w-full justify-center rounded-xl border-border bg-muted/40 text-base text-foreground hover:bg-muted/70"
                    onClick={handleGoogleSignIn}
                    disabled={loading || googleLoading}
                  >
                    <svg className="mr-2 size-5" viewBox="0 0 24 24">
                      <path
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        fill="#4285F4"
                      />
                      <path
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        fill="#34A853"
                      />
                      <path
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                        fill="#FBBC05"
                      />
                      <path
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                        fill="#EA4335"
                      />
                    </svg>
                    {googleLoading ? "Loading..." : "Continue with Google"}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    className="h-14 w-full justify-center rounded-xl border-border bg-muted/40 text-base text-foreground hover:bg-muted/70"
                    onClick={() => setShowEmailForm(true)}
                    disabled={loading || googleLoading}
                  >
                    <EnvelopeSimpleIcon className="mr-2 size-5" />
                    Continue with Email
                  </Button>

                  {currentProduct.id === "presence-studio" && (
                    <>
                      {fanvueStatus && (
                        <p role="alert" className="text-sm text-destructive">
                          {fanvueStatus === "cancelled"
                            ? "Fanvue sign-in was cancelled. You can try again."
                            : "We couldn’t complete Fanvue sign-in. Try again or contact support."}
                        </p>
                      )}
                      <p className="px-1 text-xs text-muted-foreground">
                        Already have a workspace? Sign in as usual and connect Fanvue in Content to use Fanvue sign-in next time.
                      </p>
                    </>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} className={cn("space-y-3", !showEmailForm && "hidden")}>
                <Input
                  id="email"
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={loading || googleLoading}
                  className="h-14 rounded-xl border-input bg-background text-base text-foreground placeholder:text-muted-foreground focus-visible:ring-primary/60"
                />
                <Input
                  id="password"
                  type="password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={loading || googleLoading}
                  minLength={6}
                  className="h-14 rounded-xl border-input bg-background text-base text-foreground placeholder:text-muted-foreground focus-visible:ring-primary/60"
                />

                {showEmailForm && <TurnstileWidget ref={turnstileRef} onToken={setCaptchaToken} />}

                {error && (
                  <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {error}
                  </p>
                )}

                {message && (
                  <p className="rounded-xl border border-primary/35 bg-primary/10 px-3 py-2 text-sm text-primary">
                    {message}
                  </p>
                )}

                <Button
                  type="submit"
                  className="h-14 w-full rounded-xl bg-primary text-2xl font-semibold text-primary-foreground hover:bg-primary/90"
                  disabled={loading || googleLoading}
                >
                  {loading ? "Loading..." : mode === "login" ? "Log in" : "Sign up"}
                </Button>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={handleBack}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
                  >
                    <ArrowLeftIcon className="size-4" />
                    Back
                  </button>
                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() => toast.info("Enter your email to receive a reset link.")}
                      className="text-sm font-semibold text-muted-foreground hover:text-foreground"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
              </form>

              <p className="text-center text-xl text-foreground">
                {mode === "login" ? "Don't have an account? " : "Already have an account? "}
                <button
                  type="button"
                  onClick={toggleMode}
                  className="font-semibold text-primary underline underline-offset-4 hover:text-primary/90"
                >
                  {mode === "login" ? "Sign up" : "Sign in"}
                </button>
              </p>
            </div>

            <p className="mt-16 text-center text-xs text-muted-foreground sm:mt-24">
              By creating an account, you acknowledge the
              {" "}
              <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
                Privacy Policy
              </Link>
              . Full app access requires accepting the current
              {" "}
              <Link href="/terms" className="underline underline-offset-2 hover:text-foreground">
                Terms of Use
              </Link>
              {" "}
              during onboarding. You must be at least 18 years old.
            </p>
          </div>
        </section>

        <section className="hidden py-3 pr-3 pl-1 lg:flex lg:items-center lg:justify-center">
          <div className="relative h-[calc(100vh-5rem)] w-full max-h-[calc(100vh-5rem)] overflow-hidden rounded-2xl border border-border bg-muted shadow-depth-l">
            {activeItem.media.type === "image" ? (
              <Image
                src={activeItem.media.src}
                alt="Showcase media"
                fill
                className="object-cover"
                priority
              />
            ) : (
              <video
                key={activeItem.media.src}
                className="h-full w-full object-cover"
                autoPlay
                muted
                playsInline
                preload="metadata"
                onLoadedMetadata={(event) => {
                  const durationMs = Math.round(event.currentTarget.duration * 1000)
                  if (!Number.isFinite(durationMs) || durationMs <= 0) return

                  setShowcaseDurationsMs((current) =>
                    current[activeItem.id] === durationMs ? current : { ...current, [activeItem.id]: durationMs },
                  )
                }}
                onEnded={() => {
                  setActiveShowcase((current) => (current + 1) % showcaseItems.length)
                }}
              >
                <source
                  src={activeItem.media.src}
                  type={activeItem.media.src.endsWith(".webm") ? "video/webm" : "video/mp4"}
                />
              </video>
            )}

            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 z-10 rounded-2xl shadow-lg"
            />

            <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black via-black/50 to-transparent" />

            <div className="absolute inset-x-0 bottom-0 p-6">
              <div className="flex items-center gap-2">
                {showcaseItems.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveShowcase(index)}
                    aria-label={`Go to slide ${index + 1}`}
                    className="group relative h-2.5 flex-1 overflow-hidden rounded-full bg-white/25 transition hover:bg-white/35"
                  >
                    {index < activeShowcase ? (
                      <span className="absolute inset-y-0 left-0 w-full rounded-full bg-primary" />
                    ) : index === activeShowcase ? (
                      <span
                        key={`progress-${index}-${activeShowcase}`}
                        className="absolute inset-y-0 left-0 rounded-full bg-primary"
                        style={{
                          animation: `showcase-progress ${activeDurationMs}ms linear forwards`,
                        }}
                      />
                    ) : (
                      <span className="absolute inset-y-0 left-0 w-0 rounded-full bg-primary/70" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
      <style jsx>{`
        @keyframes showcase-progress {
          from {
            width: 0%;
          }
          to {
            width: 100%;
          }
        }
      `}</style>
    </main>
  )
}
