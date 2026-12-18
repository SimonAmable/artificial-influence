"use client"

import * as React from "react"
import Image from "next/image"
import { Check, Minus, X } from "@phosphor-icons/react"
import { motion, useInView, useReducedMotion } from "motion/react"

import {
  BRANDS,
  COMPARED_BRANDS,
  COMPARISON_CHECKED_ON,
  COMPARISON_ROWS,
  LADDER_BUDGETS_DOLLARS,
  NB2_PRICE_LADDER,
  formatCents,
  imagesForBudget,
  maxSavingsMultiplier,
  type BrandId,
  type ComparisonCell,
} from "@/lib/constants/presence-comparison"
import { cn } from "@/lib/utils"

const EASE = [0.22, 1, 0.36, 1] as const
const PERKS = ["No subscription", "Credits never expire", "Packs from $5"] as const

function formatMultiplier(value: number) {
  const rounded = Math.round(value * 10) / 10
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}×`
}

function useCountUp(target: number, active: boolean, reduceMotion: boolean | null) {
  const [value, setValue] = React.useState(target)
  const fromRef = React.useRef(0)

  React.useEffect(() => {
    if (!active || reduceMotion) {
      setValue(target)
      fromRef.current = target
      return
    }

    const from = fromRef.current
    const start = performance.now()
    const duration = 600
    let frame = 0

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      setValue(Math.round(from + (target - from) * eased))
      if (progress < 1) {
        frame = requestAnimationFrame(tick)
      } else {
        fromRef.current = target
      }
    }

    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, active, reduceMotion])

  return value
}

function BrandMark({ brand, size = 32, className }: { brand: BrandId; size?: number; className?: string }) {
  const { logoSrc } = BRANDS[brand]
  const style = { width: size, height: size }

  return (
    <Image
      src={logoSrc}
      alt=""
      aria-hidden
      width={size}
      height={size}
      style={style}
      className={cn(
        "shrink-0 rounded-lg object-contain",
        brand !== "presence" && "bg-foreground/[0.04]",
        className,
      )}
    />
  )
}

function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-[22px] border border-border/70 bg-card shadow-sm", className)}>{children}</div>
  )
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{children}</p>
}

function BudgetPicker({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const reduceMotion = useReducedMotion()

  return (
    <div
      role="radiogroup"
      aria-label="Your budget"
      className="grid grid-cols-4 gap-1 rounded-full border border-border/70 bg-muted/50 p-1"
    >
      {LADDER_BUDGETS_DOLLARS.map((option) => {
        const selected = option === value
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option)}
            className={cn(
              "relative rounded-full px-2 py-1.5 text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {selected ? (
              <motion.span
                layoutId="presence-ladder-budget"
                className="absolute inset-0 rounded-full bg-primary"
                transition={{ duration: reduceMotion ? 0 : 0.28, ease: EASE }}
              />
            ) : null}
            <span className="relative">${option}</span>
          </button>
        )
      })}
    </div>
  )
}

function LadderRow({
  brand,
  cents,
  budget,
  maxImages,
  active,
  index,
}: {
  brand: BrandId
  cents: number
  budget: number
  maxImages: number
  active: boolean
  index: number
}) {
  const reduceMotion = useReducedMotion()
  const isPresence = brand === "presence"
  const images = imagesForBudget(budget, cents)
  const shown = useCountUp(images, active, reduceMotion)
  const width = `${Math.max(1.5, (images / maxImages) * 100)}%`

  return (
    <li className={cn("rounded-2xl px-3 py-3 sm:px-4", isPresence && "bg-primary/[0.08] ring-1 ring-primary/35")}>
      <div className="flex items-center gap-3">
        <BrandMark brand={brand} size={32} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p
              className={cn(
                "truncate text-sm",
                isPresence ? "font-semibold text-foreground" : "font-medium text-foreground/80",
              )}
            >
              {BRANDS[brand].name}
            </p>
            <p
              className={cn(
                "shrink-0 tabular-nums",
                isPresence ? "text-base font-bold text-foreground" : "text-sm font-medium text-muted-foreground",
              )}
            >
              {shown.toLocaleString()}
              <span className="ml-1 text-xs font-normal text-muted-foreground">images</span>
            </p>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-foreground/[0.06]">
              <motion.div
                className={cn("h-full rounded-full", isPresence ? "bg-primary" : "bg-foreground/25")}
                initial={reduceMotion ? false : { width: 0 }}
                animate={{ width: active || reduceMotion ? width : 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.6, ease: EASE, delay: reduceMotion ? 0 : index * 0.06 }}
              />
            </div>
            <span
              className={cn(
                "w-[4.5rem] shrink-0 text-right text-xs tabular-nums",
                isPresence ? "font-semibold text-primary" : "text-muted-foreground",
              )}
            >
              {formatCents(cents)} each
            </span>
          </div>
        </div>
      </div>
    </li>
  )
}

function PriceLadderCard({ active }: { active: boolean }) {
  const reduceMotion = useReducedMotion()
  const [budget, setBudget] = React.useState<number>(25)
  const ourCents = NB2_PRICE_LADDER.find((entry) => entry.brand === "presence")?.cents ?? 1
  const others = NB2_PRICE_LADDER.filter((entry) => entry.brand !== "presence")
  const cheapestOther = others[0]
  const priciestOther = others[others.length - 1]
  const maxImages = Math.max(...NB2_PRICE_LADDER.map((entry) => imagesForBudget(budget, entry.cents)))
  const ourImages = useCountUp(imagesForBudget(budget, ourCents), active, reduceMotion)

  return (
    <Card className="grid overflow-hidden lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex flex-col border-b border-border/70 p-6 sm:p-8 lg:border-b-0 lg:border-r">
        <Eyebrow>Nano Banana 2 · 1K image</Eyebrow>
        <div className="mt-4 flex items-end gap-2">
          <span className="text-6xl font-bold leading-none tracking-tight tabular-nums text-primary sm:text-7xl">
            {formatCents(ourCents)}
          </span>
          <span className="pb-1.5 text-sm text-muted-foreground">per image</span>
        </div>
        {cheapestOther && priciestOther ? (
          <p className="mt-4 text-sm leading-relaxed text-foreground/85 text-pretty">
            {formatMultiplier(cheapestOther.cents / ourCents)} cheaper than {BRANDS[cheapestOther.brand].name}, the
            next lowest, and {formatMultiplier(priciestOther.cents / ourCents)} cheaper than{" "}
            {BRANDS[priciestOther.brand].name}.
          </p>
        ) : null}

        <div className="mt-8">
          <p className="mb-2.5 text-sm font-medium text-foreground">Your budget</p>
          <BudgetPicker value={budget} onChange={setBudget} />
          <p className="mt-4 text-sm text-muted-foreground" aria-live="polite">
            <span className="text-2xl font-bold tabular-nums text-foreground">{ourImages.toLocaleString()}</span>{" "}
            images on Presence Studio for ${budget}, paid once.
          </p>
        </div>

        <ul className="mt-auto grid gap-2 pt-8 text-sm text-foreground/85">
          {PERKS.map((perk) => (
            <li key={perk} className="flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Check className="h-3 w-3" weight="bold" aria-hidden />
              </span>
              {perk}
            </li>
          ))}
        </ul>
      </div>

      <div className="p-4 sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-3 px-3 sm:px-4">
          <Eyebrow>What ${budget} gets you</Eyebrow>
          <div className="hidden sm:block">
            <Eyebrow>Images · price each</Eyebrow>
          </div>
        </div>
        <ol className="space-y-1.5">
          {NB2_PRICE_LADDER.map((entry, index) => (
            <LadderRow
              key={entry.brand}
              brand={entry.brand}
              cents={entry.cents}
              budget={budget}
              maxImages={maxImages}
              active={active}
              index={index}
            />
          ))}
        </ol>
      </div>
    </Card>
  )
}

function CellContent({ cell, isPresence }: { cell: ComparisonCell; isPresence: boolean }) {
  if (cell.kind === "unknown") {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground/60">
        <Minus className="h-3.5 w-3.5" weight="bold" aria-hidden />
        <span className="text-xs">Not listed</span>
      </span>
    )
  }

  if (cell.kind === "check" || cell.kind === "cross") {
    const Icon = cell.kind === "check" ? Check : X
    const featured = isPresence && cell.kind === "check"
    return (
      <span
        className={cn("inline-flex items-start gap-2", featured ? "font-semibold text-foreground" : "text-muted-foreground")}
      >
        <span
          className={cn(
            "mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
            featured
              ? "bg-primary text-primary-foreground"
              : cell.kind === "check"
                ? "bg-foreground/10 text-foreground/80"
                : "bg-destructive/10 text-destructive/80",
          )}
        >
          <Icon className="h-3 w-3" weight="bold" aria-hidden />
        </span>
        <span>{cell.label}</span>
      </span>
    )
  }

  return (
    <span
      className={cn("tabular-nums", cell.strong || isPresence ? "font-semibold text-foreground" : "text-muted-foreground")}
    >
      {cell.label}
    </span>
  )
}

function ComparisonTable() {
  return (
    <Card className="overflow-hidden">
      <div className="mx-auto max-w-xl px-5 pt-7 text-center sm:px-8 sm:pt-9">
        <h3 className="text-xl font-semibold tracking-tight text-balance sm:text-2xl">
          Pay once. Keep every credit.
        </h3>
        <p className="mt-2 text-sm text-muted-foreground text-pretty">
          Every other studio here bills you monthly. Presence Studio doesn&apos;t, and your credits never expire.
        </p>
      </div>
      <div className="mt-5 overflow-x-auto pb-6 sm:pb-8">
        <table className="w-full min-w-[780px] border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">How Presence Studio, Higgsfield, Fannabe, Prism and StudioTwin charge creators</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 w-[230px] bg-card px-5 py-3 sm:px-8">
                <span className="sr-only">Feature</span>
              </th>
              {COMPARED_BRANDS.map((brand) => {
                const isPresence = brand === "presence"
                return (
                  <th
                    key={brand}
                    scope="col"
                    className={cn(
                      "px-4 py-4 align-bottom font-normal",
                      isPresence && "rounded-t-2xl border-x border-t border-primary/40 bg-primary/[0.06]",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <BrandMark brand={brand} size={24} className="rounded-md" />
                      <span
                        className={cn(
                          "whitespace-nowrap",
                          isPresence ? "font-semibold text-foreground" : "font-medium text-foreground/75",
                        )}
                      >
                        {BRANDS[brand].name}
                      </span>
                    </span>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {COMPARISON_ROWS.map((row, rowIndex) => {
              const isLast = rowIndex === COMPARISON_ROWS.length - 1
              return (
                <tr key={row.id}>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-t border-border/60 bg-card px-5 py-4 align-top font-normal sm:px-8"
                  >
                    <span className="block font-medium text-foreground/90">{row.label}</span>
                    {row.hint ? <span className="mt-0.5 block text-xs text-muted-foreground">{row.hint}</span> : null}
                  </th>
                  {COMPARED_BRANDS.map((brand) => {
                    const isPresence = brand === "presence"
                    return (
                      <td
                        key={brand}
                        className={cn(
                          "border-t border-border/60 px-4 py-4 align-top",
                          isPresence && "border-x border-x-primary/40 bg-primary/[0.06]",
                          isPresence && isLast && "rounded-b-2xl border-b border-b-primary/40",
                        )}
                      >
                        <CellContent cell={row.cells[brand] ?? { kind: "unknown" }} isPresence={isPresence} />
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

type PresencePriceComparisonProps = {
  className?: string
}

export function PresencePriceComparison({ className }: PresencePriceComparisonProps) {
  const ref = React.useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, margin: "0px 0px -15% 0px" })
  const reduceMotion = useReducedMotion()
  const active = inView || Boolean(reduceMotion)
  const fadeUp = (delay: number) => ({
    initial: reduceMotion ? false : { opacity: 0, y: 12 },
    animate: active ? { opacity: 1, y: 0 } : undefined,
    transition: { duration: 0.5, ease: EASE, delay },
  })

  return (
    <section
      id="compare"
      aria-labelledby="presence-compare-title"
      className={cn("scroll-mt-24 bg-background px-4 sm:px-6 lg:px-8", className)}
    >
      <div ref={ref} className="mx-auto max-w-6xl">
        <motion.header className="mx-auto mb-10 max-w-2xl text-center" {...fadeUp(0)}>
          <h2 id="presence-compare-title" className=" text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            The same top models. Up to {formatMultiplier(maxSavingsMultiplier())} cheaper.
          </h2>
          <p className="mt-3 text-sm text-muted-foreground text-pretty sm:text-base">
            Most AI studios charge every month and take back the credits you don&apos;t use. Presence Studio is pay as
            you go: 1 credit = 1¢, packs from $5, and your credits never expire.
          </p>
        </motion.header>

        <motion.div {...fadeUp(0.08)}>
          <PriceLadderCard active={active} />
        </motion.div>

        <motion.div className="mt-4 lg:mt-6" {...fadeUp(0.16)}>
          <ComparisonTable />
        </motion.div>

        <p className="mx-auto mt-5 max-w-3xl text-center text-xs leading-relaxed text-muted-foreground">
          Regular prices from each app&apos;s public pricing, checked {COMPARISON_CHECKED_ON}, for a 1K Nano Banana 2
          image. Limited-time sales aren&apos;t included. StudioTwin uses its cheapest credit rate ($129 for 3,000
          credits). &ldquo;Not listed&rdquo; means the app&apos;s public pricing page doesn&apos;t say. Product names
          and logos belong to their owners.
        </p>
      </div>
    </section>
  )
}
