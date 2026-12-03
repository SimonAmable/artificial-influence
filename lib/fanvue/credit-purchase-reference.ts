import { createHmac, timingSafeEqual } from "node:crypto"

function signReference(reference: string, secret: string): string {
  return createHmac("sha256", secret).update(`presence-credit-purchase:${reference}`).digest("hex")
}

export function createFanvueCreditPurchaseReference(userId: string, credits: number, secret: string): string {
  const reference = `${userId}.${credits}`
  return `${reference}.${signReference(reference, secret)}`
}

export function readFanvueCreditPurchaseUserId(
  reference: unknown,
  credits: number,
  secret: string
): string | null {
  if (typeof reference !== "string") return null
  const match = /^([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.(\d+)\.([\da-f]{64})$/i.exec(reference)
  if (!match || match[2] !== String(credits)) return null

  const [, userId, pack, signature] = match
  const expected = signReference(`${userId}.${pack}`, secret)
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex")) ? userId : null
}
