import { NextResponse } from "next/server"
import { bearerChallenge, getMcpEndpointUrl, McpAuthError, requireMcpAuth, type McpScope } from "@/lib/mcp/auth"
import { formatMcpToolResult } from "@/lib/mcp/content/format-tool-result"
import { isAllowedMcpOrigin } from "@/lib/mcp/protocol/allowed-origins"
import { isObject, validateSchema } from "@/lib/mcp/protocol/validation"
import { MCP_SERVER_INFO, MCP_VERSIONS, parseRpc, requestVersion, RpcError } from "@/lib/mcp/protocol/version"
import { assertMcpReferenceScopes, auditMcpToolCall, callMcpTool, getToolDefinition, MCP_TOOLS, serializeToolDefinition } from "@/lib/mcp/tools"
import { getUnicanMediaWidgetResource, UNICAN_MEDIA_WIDGET_MIME_TYPE, UNICAN_MEDIA_WIDGET_URI } from "@/lib/mcp/widget"
import { MCP_INSTRUCTIONS, MCP_PROMPTS, getWorkflowPrompt, WORKFLOW_RESOURCE } from "@/lib/mcp/workflows"
import { startOperation } from "@/lib/mcp/operations"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 300
const capabilities = { resources: {}, prompts: {}, tools: {}, extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [UNICAN_MEDIA_WIDGET_MIME_TYPE] } } }
const backgroundTools = new Set(["generate_image", "generate_video", "generate_audio", "create_character", "create_asset", "prepare_social_post"])
const cacheableMethods = new Set(["server/discover", "tools/list", "resources/list", "resources/templates/list", "resources/read", "prompts/list"])
const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(value, { status, headers: { "cache-control": "no-store", ...headers } })

export async function GET(request: Request) {
  const url = new URL(request.url)
  if (!isAllowedMcpOrigin(request, url)) return json({ error: "Origin is not allowed" }, 403)
  try { await requireMcpAuth(request.headers, [], getMcpEndpointUrl(url)) }
  catch (error) { return failure(null, error, url) }
  return new Response(null, { status: 405, headers: { Allow: "POST", "cache-control": "no-store" } })
}
export const DELETE = GET

async function readBody(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) throw new RpcError(-32600, "Content-Type must be application/json", 415)
  if (!request.body) throw new RpcError(-32700, "Empty request")
  const reader = request.body.getReader()
  let size = 0
  const chunks: Uint8Array[] = []
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > 3 * 1024 * 1024) { await reader.cancel(); throw new RpcError(-32600, "Request too large. Use prepare_upload for large media.", 413) }
    chunks.push(value)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown }
  catch { throw new RpcError(-32700, "Parse error") }
}

export async function POST(request: Request) {
  const url = new URL(request.url)
  let id: string | number | null = null
  if (!isAllowedMcpOrigin(request, url)) return json({ error: "Origin is not allowed" }, 403)
  try {
    const auth = await requireMcpAuth(request.headers, [], getMcpEndpointUrl(url))
    const rpc = parseRpc(await readBody(request))
    id = rpc.id ?? null
    if (rpc.id === undefined) {
      if (!rpc.method.startsWith("notifications/")) throw new RpcError(-32600, "Requests must include an id")
      return new Response(null, { status: 202 })
    }
    const version = requestVersion(rpc, request.headers)
    const modern = version === "2026-07-28"
    const params = rpc.params || {}
    let result: Record<string, unknown>
    switch (rpc.method) {
      case "initialize":
        if (!isObject(params.capabilities) || !isObject(params.clientInfo)) throw new RpcError(-32602, "Client capabilities and clientInfo are required")
        result = { protocolVersion: version, capabilities, serverInfo: MCP_SERVER_INFO, instructions: MCP_INSTRUCTIONS }
        break
      case "server/discover": result = { supportedVersions: [...MCP_VERSIONS], capabilities, instructions: MCP_INSTRUCTIONS }; break
      case "ping":
        if (modern) throw new RpcError(-32601, "Method not found", 404)
        result = {}; break
      case "tools/list":
        if (params.cursor) throw new RpcError(-32602, "Invalid cursor; this catalog fits in one page")
        result = { tools: MCP_TOOLS.map(serializeToolDefinition) }; break
      case "resources/list": result = { resources: [WORKFLOW_RESOURCE, { uri: UNICAN_MEDIA_WIDGET_URI, name: "unican-media-output", title: "UniCan media", mimeType: UNICAN_MEDIA_WIDGET_MIME_TYPE }] }; break
      case "resources/templates/list": result = { resourceTemplates: [] }; break
      case "resources/read":
        if (params.uri === UNICAN_MEDIA_WIDGET_URI) result = { contents: [getUnicanMediaWidgetResource()] }
        else if (params.uri === WORKFLOW_RESOURCE.uri) result = { contents: [{ uri: WORKFLOW_RESOURCE.uri, mimeType: "text/plain", text: MCP_INSTRUCTIONS }] }
        else throw new RpcError(-32602, "Unknown resource")
        break
      case "prompts/list": result = { prompts: MCP_PROMPTS }; break
      case "prompts/get":
        try { result = getWorkflowPrompt(String(params.name), isObject(params.arguments) ? params.arguments : {}) }
        catch (error) { throw new RpcError(-32602, error instanceof Error ? error.message : "Invalid prompt") }
        break
      case "tools/call": {
        const name = typeof params.name === "string" ? params.name : ""
        const tool = getToolDefinition(name)
        if (!tool) throw new RpcError(-32602, `Unknown tool: ${name}`)
        const args = params.arguments === undefined ? {} : params.arguments
        const issue = validateSchema(tool.inputSchema, args)
        if (issue || !isObject(args)) throw new RpcError(-32602, issue || "arguments must be an object")
        const missing = tool.scopes.filter(scope => !auth.scopes.includes(scope as McpScope)) as McpScope[]
        if (missing.length) throw new McpAuthError("Reconnect UniCan and allow the permissions needed for this tool", 403, tool.scopes as McpScope[])
        assertMcpReferenceScopes({ name, args, auth })
        const execute = async () => {
          const started = Date.now()
          try {
            const value = await callMcpTool({ name, args, auth, origin: url.origin })
            const serialized = JSON.parse(JSON.stringify(value)) as Record<string, unknown>
            const outputIssue = validateSchema(tool.outputSchema, serialized)
            if (outputIssue) { console.error("[mcp-contract] Invalid result", name, outputIssue); throw new Error("UniCan returned an invalid result. Check generation history before retrying a paid request.") }
            const formatted = formatMcpToolResult(name, serialized)
            await auditMcpToolCall({ auth, toolName: name, status: formatted.isError ? "error" : "success", request: { fields: Object.keys(args) }, response: { status: serialized.status ?? null }, generationId: typeof serialized.generationId === "string" ? serialized.generationId : null, durationMs: Date.now() - started })
            return serialized
          } catch (error) {
            await auditMcpToolCall({ auth, toolName: name, status: "error", request: { fields: Object.keys(args) }, response: {}, errorMessage: error instanceof Error ? error.message.slice(0, 1000) : "Tool failed", durationMs: Date.now() - started })
            throw error
          }
        }
        try {
          const value = backgroundTools.has(name) ? await startOperation(auth, name, args, execute) : await execute()
          const formatted = formatMcpToolResult(name, value)
          const { preview, ...structuredContent } = value
          result = { content: [...formatted.content, ...(isObject(preview) && preview.type === "image" ? [preview] : [])], structuredContent, ...(formatted.isError || value.status === "failed" ? { isError: true } : {}) }
        } catch (error) {
          if (error instanceof McpAuthError) throw error
          result = { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Tool call failed" }] }
        }
        break
      }
      default: throw new RpcError(-32601, "Method not found", modern ? 404 : 200)
    }
    if (modern) result = { ...result, resultType: "complete", _meta: { "io.modelcontextprotocol/serverInfo": MCP_SERVER_INFO }, ...(cacheableMethods.has(rpc.method) ? { ttlMs: 60_000, cacheScope: "private" } : {}) }
    return json({ jsonrpc: "2.0", id, result })
  } catch (error) { return failure(id, error, url) }
}

function failure(id: string | number | null, error: unknown, url: URL) {
  if (error instanceof McpAuthError) return json({ error: error.message }, error.status, error.status === 401 || error.requiredScopes.length ? { "WWW-Authenticate": bearerChallenge(url, error.requiredScopes) } : {})
  if (error instanceof RpcError) return json({ jsonrpc: "2.0", id, error: { code: error.code, message: error.message, ...(error.data ? { data: error.data } : {}) } }, error.status)
  console.error("[mcp] Request failed", error)
  return json({ jsonrpc: "2.0", id, error: { code: -32603, message: "UniCan is temporarily unavailable" } }, 500)
}
