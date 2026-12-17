import { NextResponse, type NextRequest } from "next/server"

import {
  REFERRAL_INVITE_COOKIE,
  REFERRAL_INVITE_COOKIE_MAX_AGE_SECONDS,
  normalizeInviteCode,
} from "@/lib/referrals/shared"

/** Invite link: remembers the code, then sends the visitor to sign up. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code: rawCode } = await params
  const code = normalizeInviteCode(rawCode)
  const destination = new URL(code ? "/login?mode=signup&invited=1" : "/", request.url)
  const response = NextResponse.redirect(destination)

  // First invite wins, like the affiliate ?ref= capture.
  if (code && !request.cookies.get(REFERRAL_INVITE_COOKIE)?.value) {
    response.cookies.set(REFERRAL_INVITE_COOKIE, code, {
      maxAge: REFERRAL_INVITE_COOKIE_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
    })
  }
  return response
}
