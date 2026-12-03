import { NextRequest, NextResponse } from "next/server"
import { headers } from "next/headers"

import {
  handleFanvuePaymentSucceeded,
  handleFanvueSubscriptionActivated,
  handleFanvueSubscriptionCancelChanged,
  recordFanvueWebhookEvent,
  type FanvuePaymentPayload,
} from "@/lib/fanvue/billing-service"
import { verifyFanvueWebhookSignature } from "@/lib/fanvue/verify-webhook"

export const runtime = "nodejs"

async function readRawBody(request: NextRequest): Promise<string> {
  const buffer = await request.arrayBuffer()
  return Buffer.from(buffer).toString("utf8")
}

export async function POST(request: NextRequest) {
  const signingSecret = process.env.FANVUE_WEBHOOK_SECRET?.trim()
  if (!signingSecret) {
    console.error("[fanvue/webhook] FANVUE_WEBHOOK_SECRET is not configured")
    return NextResponse.json({ error: "Webhook not configured" }, { status: 500 })
  }

  const rawBody = await readRawBody(request)
  const signature = (await headers()).get("x-fanvue-signature")

  if (!verifyFanvueWebhookSignature(rawBody, signature, signingSecret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
  }

  let envelope: {
    id?: string
    type?: string
    data?: FanvuePaymentPayload
  }

  try {
    envelope = JSON.parse(rawBody) as typeof envelope
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const eventId = envelope?.id
  const eventType = envelope?.type
  if (!eventId || !eventType) {
    return NextResponse.json({ error: "Missing event id or type" }, { status: 400 })
  }

  try {
    const resource = envelope.data
    if (eventType === "app.payment.succeeded" && resource?.billing_reason === "one_time") {
      // The purchase invoice is idempotent. Fulfill before recording the event so failed grants can retry.
      await handleFanvuePaymentSucceeded(resource, signingSecret)
      await recordFanvueWebhookEvent(eventId, eventType, envelope)
      return NextResponse.json({ received: true })
    }

    const isNew = await recordFanvueWebhookEvent(eventId, eventType, envelope)
    if (!isNew) {
      return NextResponse.json({ received: true, duplicate: true })
    }

    switch (eventType) {
      case "app.subscription.activated":
        await handleFanvueSubscriptionActivated(resource as never)
        break
      case "app.subscription.cancel_at_period_end_changed":
        await handleFanvueSubscriptionCancelChanged(resource as never)
        break
      case "app.payment.succeeded":
        if (resource) await handleFanvuePaymentSucceeded(resource, signingSecret)
        break
      default:
        console.log("[fanvue/webhook] ignored event", eventType)
    }
  } catch (error) {
    console.error("[fanvue/webhook] handler failed:", error)
    return NextResponse.json({ error: "Handler failed" }, { status: 500 })
  }

  return NextResponse.json({ received: true })
}
