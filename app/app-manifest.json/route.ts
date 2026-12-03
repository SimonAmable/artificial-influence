import { isPresenceProduct } from "@/lib/product/require-presence"

export function GET() {
  if (!isPresenceProduct()) return new Response(null, { status: 404 })

  return Response.json({
    manifestVersion: 1,
    access: {
      type: "off_platform",
      url: "https://www.artificialinfluence.tech",
    },
    webhooks: {
      destinations: [{
        topic: "app.payment.succeeded",
        url: "https://www.artificialinfluence.tech/api/webhooks/fanvue",
      }],
    },
  })
}
