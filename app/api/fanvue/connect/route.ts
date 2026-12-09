import { NextResponse } from "next/server"

import { resolveFanvueOAuthOrigin } from "@/lib/fanvue/config"
import { beginFanvueOAuth } from "@/lib/fanvue/oauth-state"
import { requirePresenceProductResponse } from "@/lib/product/require-presence"
import { parseSocialOAuthReturnPath } from "@/lib/social/oauth-return"
import { createClient } from "@/lib/supabase/server"

export async function GET(request: Request) {
  const blocked = requirePresenceProductResponse()
  if (blocked) return blocked

  const url = new URL(request.url)
  const origin = resolveFanvueOAuthOrigin(url)
  if (url.origin !== origin) return NextResponse.redirect(new URL(`${url.pathname}${url.search}`, origin), 302)

  const returnPath = parseSocialOAuthReturnPath(url.searchParams.get("next")) ?? "/content"
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(returnPath)}`, origin), 302)

  return beginFanvueOAuth(url, { kind: "connect", userId: user.id, returnPath })
    ?? NextResponse.redirect(new URL(`${returnPath}?provider=fanvue&error=Fanvue%20connection%20is%20unavailable.`, origin), 302)
}
