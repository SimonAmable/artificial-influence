import { isObject } from "./validation"

export const MCP_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"] as const
export const MCP_SERVER_INFO = { name: "unican-mcp", title: "UniCan", version: "1.0.0" }
export class RpcError extends Error {
  constructor(public code: number, message: string, public status = 400, public data?: Record<string, unknown>) { super(message) }
}

export function parseRpc(value: unknown) {
  if (!isObject(value) || value.jsonrpc !== "2.0" || typeof value.method !== "string" || !value.method ||
      ("id" in value && typeof value.id !== "string" && !(typeof value.id === "number" && Number.isSafeInteger(value.id))) ||
      (value.params !== undefined && !isObject(value.params))) throw new RpcError(-32600, "Invalid JSON-RPC request")
  return value as { jsonrpc: "2.0"; id?: string | number; method: string; params?: Record<string, unknown> }
}

export function requestVersion(rpc: ReturnType<typeof parseRpc>, headers: Headers) {
  const params = rpc.params || {}
  const meta = isObject(params._meta) ? params._meta : {}
  const bodyVersion = meta["io.modelcontextprotocol/protocolVersion"]
  const header = headers.get("mcp-protocol-version")
  if (rpc.method === "initialize") {
    if (typeof params.protocolVersion !== "string") throw new RpcError(-32602, "protocolVersion is required")
    return ["2025-03-26", "2025-06-18", "2025-11-25"].includes(params.protocolVersion) ? params.protocolVersion : "2025-11-25"
  }
  const version = typeof bodyVersion === "string" ? bodyVersion : header || "2025-03-26"
  if (!(MCP_VERSIONS as readonly string[]).includes(version)) throw new RpcError(-32022, "Unsupported protocol version", 400, { requested: version, supported: [...MCP_VERSIONS] })
  if (version === "2026-07-28") {
    if (header !== version || bodyVersion !== version || headers.get("mcp-method") !== rpc.method) throw new RpcError(-32020, "Missing or mismatched MCP request headers")
    if (!isObject(meta["io.modelcontextprotocol/clientCapabilities"])) throw new RpcError(-32602, "Per-request clientCapabilities are required")
    if (["tools/call", "resources/read", "prompts/get"].includes(rpc.method)) {
      let name = headers.get("mcp-name")
      if (name?.startsWith("=?base64?") && name.endsWith("?=")) name = Buffer.from(name.slice(9, -2), "base64").toString("utf8")
      if (!name || name !== (rpc.method === "resources/read" ? params.uri : params.name)) throw new RpcError(-32020, "Missing or mismatched Mcp-Name header")
    }
  } else if (header && header !== version) throw new RpcError(-32020, "Protocol version header mismatch")
  return version
}
