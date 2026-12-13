import { currentProduct } from "@/lib/product/current"

export const hasUnicanMediaTools = currentProduct.id === "unican"

export function isIdentitySwapTool(value: unknown): boolean {
  if (typeof value !== "string") return false
  const tool = value.trim().toLowerCase().replace(/^custom\//, "").replace(/[-_ ]/g, "")
  return tool === "faceswap" || tool === "characterswap"
}
