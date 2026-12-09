import { NextResponse } from "next/server"

import { resolveFanvueOAuthOrigin } from "@/lib/fanvue/config"
import { beginFanvueOAuth } from "@/lib/fanvue/oauth-state"
import { requirePresenceProductResponse } from "@/lib/product/require-presence"
import { createClient } from "@/lib/supabase/server"

export async function GET(request: Request) {
  const blocked = requirePresenceProductResponse()
  if (blocked) return blocked

  const url = new URL(request.url)
  const origin = resolveFanvueOAuthOrigin(url)
  if (url.origin !== origin) return NextResponse.redirect(new URL(url.pathname, origin), 302)

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (user) return NextResponse.redirect(new URL("/dashboard", origin), 302)

  return beginFanvueOAuth(url, { kind: "login" })
    ?? NextResponse.redirect(new URL("/login?fanvue=unavailable", origin), 302)
}
