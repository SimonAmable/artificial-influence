import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { ReferralsPage } from "@/components/referrals/referrals-page"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = {
  title: "Invite friends, get free credits",
}

export default async function Page() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect("/login?next=/referrals")

  return <ReferralsPage />
}
