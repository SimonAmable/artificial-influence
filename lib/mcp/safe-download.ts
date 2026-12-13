import { lookup } from "node:dns/promises"
import { request } from "node:https"
import { isIP } from "node:net"
import { isPrivateIpAddress } from "@/lib/server/web-research/url-safety"

// Resolve once, reject private addresses, and pin that address for the actual TLS request.
// Validate every redirect before sending it; never forward credentials to source URLs.
export async function downloadMcpMedia(raw: string, maxBytes = 100 * 1024 * 1024, hops = 0): Promise<Buffer> {
  const url = new URL(raw)
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || hops > 3) throw new Error("Use a public HTTPS media URL without credentials")
  const host = url.hostname.replace(/^\[|\]$/g, "")
  // IPv4-only resolution also excludes IPv4-mapped IPv6 address bypasses.
  if (isIP(host) === 6) throw new Error("IPv6 literal media URLs are not supported")
  const addresses = await lookup(host, { all: true, family: 4 })
  if (!addresses.length || addresses.some(item => isPrivateIpAddress(item.address))) throw new Error("Private network media URLs are not allowed")
  return new Promise((resolve, reject) => {
    const req = request(url, { method: "GET", family: 4, signal: AbortSignal.timeout(30_000), lookup: (_host, _options, callback) => callback(null, addresses[0].address, 4) }, response => {
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume()
        void downloadMcpMedia(new URL(response.headers.location, url).href, maxBytes, hops + 1).then(resolve, reject)
        return
      }
      if (response.statusCode !== 200 || Number(response.headers["content-length"] || 0) > maxBytes) { response.destroy(); reject(new Error("Media download failed or exceeds the upload size limit")); return }
      const chunks: Buffer[] = []
      let bytes = 0
      response.on("data", (chunk: Buffer) => { bytes += chunk.length; if (bytes > maxBytes) { response.destroy(new Error("Media exceeds the upload size limit")); return }; chunks.push(chunk) })
      response.on("error", reject)
      response.on("end", () => resolve(Buffer.concat(chunks)))
    })
    req.on("error", reject)
    req.end()
  })
}
