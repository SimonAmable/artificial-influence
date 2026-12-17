import Link from 'next/link'
import { redirect } from 'next/navigation'
import { HourglassMedium } from '@phosphor-icons/react/dist/ssr'

import { AffiliateApplicationForm } from '@/components/affiliate/affiliate-application-form'
import { AffiliateDashboard } from '@/components/affiliate/affiliate-dashboard'
import { Button } from '@/components/ui/button'
import { getAffiliateProgramAgreementText } from '@/lib/affiliate/get-affiliate-agreement-text'
import { createClient } from '@/lib/supabase/server'

export default async function AffiliatePage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login?next=/affiliate')
  }

  const { data: affiliate } = await supabase
    .from('affiliates')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle()

  if (!affiliate) {
    const [{ data: application }, { data: profile }] = await Promise.all([
      supabase
        .from('affiliate_applications')
        .select('status, review_note, created_at')
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle(),
    ])

    return (
      <div className="mx-auto w-full max-w-2xl px-4 pb-16 pt-20 sm:pt-24">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Affiliate program</h1>
          <p className="max-w-xl text-base text-muted-foreground">
            For creators and community owners. Earn 20% cash commission on what the people you bring in
            pay, for 12 months each. We review every application by hand.
          </p>
          <p className="text-sm text-muted-foreground">
            Just want free credits for inviting friends?{' '}
            <Link href="/referrals" className="font-medium text-primary underline-offset-4 hover:underline">
              Use your invite link
            </Link>
            .
          </p>
        </div>

        <div className="mt-8 rounded-2xl border border-border bg-card/60 p-5 sm:p-6">
          {application?.status === 'pending' ? (
            <div className="flex flex-col items-start gap-3">
              <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                <HourglassMedium className="size-5" />
              </div>
              <h2 className="text-lg font-semibold text-foreground">Application received</h2>
              <p className="text-sm text-muted-foreground">
                Thanks for applying. We&apos;ll review it and email you. Your affiliate dashboard opens here
                once you&apos;re approved.
              </p>
              <Button asChild variant="secondary" className="rounded-full">
                <Link href="/referrals">Invite friends in the meantime</Link>
              </Button>
            </div>
          ) : (
            <AffiliateApplicationForm
              agreementText={getAffiliateProgramAgreementText()}
              defaultEmail={user.email ?? ''}
              defaultName={profile?.full_name ?? ''}
              rejectedNote={application?.status === 'rejected' ? application.review_note ?? null : undefined}
            />
          )}
        </div>
      </div>
    )
  }

  const { data: referrals } = await supabase
    .from('affiliate_referrals')
    .select('id, first_converted_at, commission_eligible_until')
    .eq('affiliate_id', affiliate.id)

  const { data: commissions } = await supabase
    .from('affiliate_commissions')
    .select('*')
    .eq('affiliate_id', affiliate.id)
    .order('created_at', { ascending: false })
    .limit(50)

  const appOrigin =
    process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

  return (
    <AffiliateDashboard
      appOrigin={appOrigin}
      affiliate={affiliate}
      referrals={referrals ?? []}
      commissions={commissions ?? []}
    />
  )
}
