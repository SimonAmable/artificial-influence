import { NextResponse } from "next/server"

import { resolveFanvueOAuthOrigin } from "@/lib/fanvue/config"
import { beginFanvueOAuth, getFanvueSignInReturnPath } from "@/lib/fanvue/oauth-state"
import { requirePresenceProductResponse } from "@/lib/product/require-presence"
import { createClient } from "@/lib/supabase/server"

export async function GET(request: Request) {
  const blocked = requirePresenceProductResponse()
  if (blocked) return blocked

  const url = new URL(request.url)
  const origin = resolveFanvueOAuthOrigin(url)
  const returnPath = getFanvueSignInReturnPath(url.searchParams.get("next"))
  if (url.origin !== origin) return NextResponse.redirect(new URL(url.pathname + url.search, origin), 302)

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (user) return NextResponse.redirect(new URL(returnPath, origin), 302)

  const retry = new URL("/login", origin)
  retry.searchParams.set("fanvue", "unavailable")
  if (returnPath === "/pricing") retry.searchParams.set("next", returnPath)
  return beginFanvueOAuth(url, { kind: "login", returnPath }) ?? NextResponse.redirect(retry, 302)
}
