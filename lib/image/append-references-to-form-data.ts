import type { ImageUpload } from "@/components/shared/upload/photo-upload"
import { absolutizeAssetUrl } from "@/lib/assets/absolutize-asset-url"
import { ensureStoredReferenceImage } from "@/lib/image/ensure-stored-reference-image"

/**
 * Append reference images as stored URLs.
 * Local files are uploaded first so the generate-image request stays small.
 * Vercel rejects function bodies over ~4.5MB (FUNCTION_PAYLOAD_TOO_LARGE),
 * which two phone photos already exceed.
 */
export async function appendImageReferencesToFormData(
  formData: FormData,
  images: ImageUpload[],
): Promise<void> {
  const stored = await Promise.all(images.map((image) => ensureStoredReferenceImage(image)))

  for (const image of stored) {
    if (!image?.url) continue
    formData.append("referenceImageUrls", absolutizeAssetUrl(image.url))
  }
}
