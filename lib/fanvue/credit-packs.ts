/**
 * One-time Fanvue credit packs. 1 credit = 1 cent.
 * `itemKey` names the Fanvue item env var (FANVUE_ITEM_CREDITS_<itemKey>_UUID). It keeps the
 * original pack sizes so the items already created on Fanvue keep working.
 */
export const FANVUE_CREDIT_PACKS = [
  { credits: 500, amountCents: 500, itemKey: 100 },
  { credits: 1000, amountCents: 1000, itemKey: 200 },
  { credits: 2500, amountCents: 2500, itemKey: 500 },
  { credits: 5000, amountCents: 5000, itemKey: 1000 },
  { credits: 10000, amountCents: 10000, itemKey: 2000 },
] as const

export type FanvueCreditPack = (typeof FANVUE_CREDIT_PACKS)[number]

export function findFanvueCreditPack(credits: unknown): FanvueCreditPack | undefined {
  return FANVUE_CREDIT_PACKS.find((pack) => pack.credits === credits)
}
