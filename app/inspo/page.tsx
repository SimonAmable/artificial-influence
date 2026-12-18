import { InspoPage } from "@/components/inspo/inspo-page"
import { fetchInspoLibrary, hasInspoFullAccess } from "@/lib/inspo/server"
import { createClient } from "@/lib/supabase/server"

export const metadata = {
  title: "Viral Inspo",
  description: "Posts that beat their creator's usual numbers. Recreate any of them with your character in one click.",
}

export default async function InspoRoute() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const fullAccess = await hasInspoFullAccess(user?.id ?? null)
  const { library, error } = await fetchInspoLibrary(fullAccess)

  return (
    <main className="min-h-screen bg-background">
      <InspoPage library={library} error={error} signedIn={!!user} fullAccess={fullAccess} />
    </main>
  )
}
