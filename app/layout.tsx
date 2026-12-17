import type { Metadata } from "next"
import "./globals.css"
import { ThemeProvider } from "@/components/app/theme-provider"
import { Header } from "@/components/app/header"
import { TermsAcceptanceGate } from "@/components/app/terms-acceptance-gate"
import { LayoutModeProviderWrapper } from "@/components/shared/layout/layout-mode-provider-wrapper"
import { Toaster } from "@/components/ui/sonner"
import { AIChatDesktopDock, AIChatProvider } from "@/components/ai-chat"
import { Analytics } from "@vercel/analytics/next"
import { AffiliateRefCapture } from "@/components/affiliate/affiliate-ref-capture"
import { ReferralClaim } from "@/components/referrals/referral-claim"
import { SitewideJsonLd } from "@/components/seo/sitewide-jsonld"
import { getSiteBaseUrl } from "@/lib/seo/site-url"
import { PricingUpsellController } from "@/components/pricing/pricing-upsell-controller"
import { TooltipProvider } from "@/components/ui/tooltip"
import { GenerationTasksProvider } from "@/components/generation-companion/generation-tasks-provider"
import { BloopCompanion } from "@/components/generation-companion/bloop-companion"
import { fontBrand } from "@/lib/fonts/brand"
import { currentProduct } from "@/lib/product/current"
import { getCurrentTermsDocument } from "@/lib/legal/terms-acceptance"

const siteBase = getSiteBaseUrl()

export const metadata: Metadata = {
  metadataBase: new URL(siteBase),
  title: {
    default: currentProduct.metadata.title,
    template: currentProduct.metadata.titleTemplate,
  },
  description: currentProduct.metadata.description,
  icons: {
    icon: currentProduct.favicon,
    apple: currentProduct.appleTouchIcon,
  },
  manifest: currentProduct.webManifest,
  openGraph: {
    siteName: currentProduct.name,
    type: "website",
    locale: "en_US",
    url: siteBase,
    images: currentProduct.metadata.ogImage ? [currentProduct.metadata.ogImage] : undefined,
  },
  twitter: {
    card: "summary_large_image",
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const currentTermsVersion = getCurrentTermsDocument().version

  return (
    <html
      lang="en"
      className={`${currentProduct.themeClass} ${fontBrand.variable}`}
      data-product={currentProduct.id}
      suppressHydrationWarning
    >
      <body className="font-sans antialiased">
        <script src="https://mcp.figma.com/mcp/html-to-design/capture.js" async></script>
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          <TooltipProvider>
            <GenerationTasksProvider>
            <AIChatProvider>
              <LayoutModeProviderWrapper>
                <AffiliateRefCapture />
                <ReferralClaim />
                <Header />
                <div className="flex w-full items-start">
                  <main className="min-w-0 flex-1">{children}</main>
                  <AIChatDesktopDock />
                </div>
              </LayoutModeProviderWrapper>
              <Toaster />
              <PricingUpsellController />
               <TermsAcceptanceGate currentTermsVersion={currentTermsVersion} />
               <BloopCompanion />
            </AIChatProvider>
            </GenerationTasksProvider>
          </TooltipProvider>
        </ThemeProvider>
        <Analytics />
        <SitewideJsonLd />
      </body>
    </html>
  )
}
