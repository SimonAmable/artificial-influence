import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { ViralClonerTool } from "@/components/tools/viral-cloner"
import { hasUnicanMediaTools } from "@/lib/product/media-tools"

export const metadata: Metadata = hasUnicanMediaTools ? {
  title: "Viral Cloner",
  description: "Clone public social posts onto your reference character with upfront pricing.",
} : {}

export default function ViralClonerPage() {
  if (!hasUnicanMediaTools) notFound()
  return (
    <Suspense fallback={null}>
      <ViralClonerTool />
    </Suspense>
  )
}