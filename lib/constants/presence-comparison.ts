/**
 * Competitor comparison shown on the Presence landing and pricing pages.
 *
 * Competitor numbers are regular (not sale) prices from each app's public pricing on
 * COMPARISON_CHECKED_ON; re-check them before changing the date. Presence prices must match
 * `models.pricing_config` in production (1 credit = 1 cent).
 */

export const COMPARISON_CHECKED_ON = "December 17, 2026"

export type BrandId = "presence" | "higgsfield" | "fannabe" | "prism" | "studiotwin"

export type Brand = {
  id: BrandId
  name: string
  /** Square logo in /public. */
  logoSrc: string
  href?: string
}

export const BRANDS: Record<BrandId, Brand> = {
  presence: { id: "presence", name: "Presence Studio", logoSrc: "/presence_studio_logo.png" },
  higgsfield: { id: "higgsfield", name: "Higgsfield", logoSrc: "/brands/higgsfield.png", href: "https://higgsfield.ai/pricing" },
  fannabe: { id: "fannabe", name: "Fannabe", logoSrc: "/brands/fannabe.png", href: "https://www.fannabe.com/pricing" },
  prism: { id: "prism", name: "Prism", logoSrc: "/brands/prism.png", href: "https://prism-builder.com" },
  studiotwin: { id: "studiotwin", name: "StudioTwin", logoSrc: "/brands/studiotwin.png", href: "https://studio.creatortwin.me" },
}

/** Every brand compared, in table order. */
export const COMPARED_BRANDS: BrandId[] = ["presence", "higgsfield", "fannabe", "prism", "studiotwin"]

/**
 * Presence credits for one Nano Banana 2 image at 1K (1 credit = 1 cent).
 * Matches migration 20261218010000_nano_banana_five_cents.
 */
export const PRESENCE_NB2_1K_CREDITS = 5

/** StudioTwin's cheapest credit: Ultra, $129 for 3,000 credits. */
const STUDIOTWIN_BEST_CENTS_PER_CREDIT = (129 * 100) / 3000

export type LadderEntry = { brand: BrandId; cents: number }

/** Price of one Nano Banana 2 image at 1K, in cents, cheapest first. */
export const NB2_PRICE_LADDER: LadderEntry[] = [
  { brand: "presence" as const, cents: PRESENCE_NB2_1K_CREDITS },
  { brand: "higgsfield" as const, cents: 10 },
  { brand: "fannabe" as const, cents: 18 },
  { brand: "prism" as const, cents: 24 },
  // StudioTwin lists Nano Banana 2 at 7 credits; priced at its cheapest credit.
  { brand: "studiotwin" as const, cents: 7 * STUDIOTWIN_BEST_CENTS_PER_CREDIT },
].sort((a, b) => a.cents - b.cents)

export const LADDER_BUDGETS_DOLLARS = [10, 25, 50, 100] as const

export function imagesForBudget(budgetDollars: number, centsPerImage: number): number {
  return Math.floor((budgetDollars * 100) / centsPerImage + 1e-9)
}

export function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

/** How many times cheaper Presence is than the priciest app on the ladder. */
export function maxSavingsMultiplier(ladder: LadderEntry[] = NB2_PRICE_LADDER): number {
  const ours = ladder.find((entry) => entry.brand === "presence")?.cents ?? 1
  return Math.max(...ladder.map((entry) => entry.cents)) / ours
}

/** `check` and `cross` say whether the answer is good for the creator, not whether it is "yes". */
export type ComparisonCell =
  | { kind: "check"; label: string }
  | { kind: "cross"; label: string }
  | { kind: "text"; label: string; strong?: boolean }
  | { kind: "unknown" }

export type ComparisonRow = {
  id: string
  label: string
  hint?: string
  cells: Partial<Record<BrandId, ComparisonCell>>
}

function nb2PriceCell(brand: BrandId): ComparisonCell {
  const entry = NB2_PRICE_LADDER.find((item) => item.brand === brand)
  return entry ? { kind: "text", label: formatCents(entry.cents), strong: brand === "presence" } : { kind: "unknown" }
}

export const COMPARISON_ROWS: ComparisonRow[] = [
  {
    id: "nb2",
    label: "Nano Banana 2 image (1K)",
    cells: Object.fromEntries(COMPARED_BRANDS.map((brand) => [brand, nb2PriceCell(brand)])),
  },
  {
    id: "starts-at",
    label: "Lowest paid price",
    cells: {
      presence: { kind: "text", label: "$5 once", strong: true },
      higgsfield: { kind: "text", label: "$19 / month, billed yearly" },
      fannabe: { kind: "text", label: "$19 / month" },
      prism: { kind: "text", label: "$19 / month" },
      studiotwin: { kind: "text", label: "$29 / month" },
    },
  },
  {
    id: "subscription",
    label: "Monthly subscription",
    cells: {
      presence: { kind: "check", label: "None, pay as you go" },
      higgsfield: { kind: "cross", label: "Required" },
      fannabe: { kind: "cross", label: "Required" },
      prism: { kind: "cross", label: "Required" },
      studiotwin: { kind: "cross", label: "Required" },
    },
  },
  {
    id: "credit-expiry",
    label: "Unused credits",
    cells: {
      presence: { kind: "check", label: "Never expire" },
      higgsfield: { kind: "unknown" },
      fannabe: { kind: "cross", label: "Expire after 90 days" },
      prism: { kind: "unknown" },
      studiotwin: { kind: "cross", label: "Reset every month" },
    },
  },
  {
    id: "free-trial",
    label: "Free to try",
    cells: {
      presence: { kind: "check", label: "50 credits, about 10 images" },
      higgsfield: { kind: "check", label: "Limited free use" },
      fannabe: { kind: "cross", label: "No free plan" },
      prism: { kind: "check", label: "100 credits, about 4 images" },
      studiotwin: { kind: "cross", label: "No free plan" },
    },
  },
  {
    id: "all-models",
    label: "Every premium model on the cheapest plan",
    hint: "Seedance 2.5 and Kling without upgrading",
    cells: {
      presence: { kind: "check", label: "Yes" },
      higgsfield: { kind: "cross", label: "Selected models only" },
      fannabe: { kind: "cross", label: "From $49 / month" },
      prism: { kind: "check", label: "Yes" },
      studiotwin: { kind: "check", label: "Yes" },
    },
  },
]
