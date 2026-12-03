export const FANVUE_CREDIT_PACKS = [
  { credits: 100, amountCents: 500 },
  { credits: 200, amountCents: 1000 },
  { credits: 500, amountCents: 2500 },
  { credits: 1000, amountCents: 5000 },
  { credits: 2000, amountCents: 10000 },
] as const

export type FanvueCreditPack = (typeof FANVUE_CREDIT_PACKS)[number]

export function findFanvueCreditPack(credits: unknown): FanvueCreditPack | undefined {
  return FANVUE_CREDIT_PACKS.find((pack) => pack.credits === credits)
}
