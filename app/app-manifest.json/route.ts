import { isPresenceProduct } from "@/lib/product/require-presence"
import { FANVUE_APP_SCOPES, FANVUE_PRODUCTION_ORIGIN, FANVUE_PRODUCTION_REDIRECT_URI } from "@/lib/fanvue/config"

export function GET() {
  if (!isPresenceProduct()) return new Response(null, { status: 404 })

  return Response.json({
    manifestVersion: 1,
    access: {
      type: "off_platform",
      url: FANVUE_PRODUCTION_ORIGIN,
      postInstallUrl: `${FANVUE_PRODUCTION_ORIGIN}/login`,
    },
    oauth: {
      scopes: FANVUE_APP_SCOPES,
      redirectUris: [FANVUE_PRODUCTION_REDIRECT_URI],
    },
    webhooks: {
      destinations: [{
        topic: "app.payment.succeeded",
        url: `${FANVUE_PRODUCTION_ORIGIN}/api/webhooks/fanvue`,
      }],
    },
  })
}
