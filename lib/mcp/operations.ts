import { createHash } from "node:crypto"
import { waitUntil } from "@vercel/functions"
import { createServiceRoleClient } from "@/lib/supabase/service-role"
import { McpAuthError, type McpAuthContext } from "./auth"

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}`
  return JSON.stringify(value)
}
export function operationHash(args: Record<string, unknown>) {
  const payload = { ...args }; delete payload.idempotencyKey
  return createHash("sha256").update(canonical(payload)).digest("hex")
}
function admin() { const db = createServiceRoleClient(); if (!db) throw new Error("Job tracking is unavailable"); return db }

export async function getOperation(auth: McpAuthContext, operationId: string) {
  const { data, error } = await admin().from("mcp_operations").select("id,status,result,error,created_at,updated_at,tool_name").eq("id", operationId).eq("user_id", auth.user.id).maybeSingle()
  if (error || !data) throw new Error("Operation not found in this account")
  const scope = data.tool_name === "prepare_social_post" ? "social:write" : ["create_asset", "create_character"].includes(data.tool_name) ? "assets:write" : "generations:write"
  if (!auth.scopes.includes(scope)) throw new McpAuthError("This operation requires its original tool permission", 403, [scope])
  const interrupted = data.status === "running" && Date.parse(data.created_at) < Date.now() - 10 * 60_000
  return { ...(data.result || {}), operationId: data.id, operationStatus: interrupted ? "indeterminate" : data.status, status: data.result?.status || (interrupted ? "indeterminate" : data.status === "running" ? "pending" : data.status), error: data.error || data.result?.error || null, retryAfterMs: data.status === "running" ? 3000 : null, guidance: interrupted ? "Submission outcome is unknown. Check list_generations before starting another paid request. Reusing this idempotency key will not resubmit it." : data.status === "running" ? "Call get_operation with this operationId. Do not start another generation." : "If the result includes a pending generationId, call get_generation for the provider's latest status." }
}

export async function startOperation(auth: McpAuthContext, name: string, args: Record<string, unknown>, execute: () => Promise<unknown>) {
  const key = args.idempotencyKey
  if (typeof key !== "string" || key.length < 8 || key.length > 128) throw new Error("Provide an idempotencyKey (8–128 characters) and reuse it only for retries of this request")
  const db = admin()
  const hash = operationHash(args)
  const { data, error } = await db.from("mcp_operations").insert({ user_id: auth.user.id, client_id: auth.clientId, tool_name: name, idempotency_key: key, request_hash: hash }).select("id").single()
  if (error) {
    if (error.code !== "23505") throw new Error("Could not safely record this request; nothing was submitted")
    const { data: existing, error: lookupError } = await db.from("mcp_operations").select("id,request_hash").eq("user_id", auth.user.id).eq("tool_name", name).eq("idempotency_key", key).single()
    if (lookupError || !existing) throw new Error("Could not retrieve the existing operation")
    if (existing.request_hash !== hash) throw new Error("This idempotencyKey belongs to different arguments. Use a new key for a new request.")
    return getOperation(auth, existing.id)
  }
  const work = (async () => {
    try {
      const result = await execute()
      const failed = !!result && typeof result === "object" && "status" in result && ["failed", "error", "cancelled", "canceled"].includes(String(result.status))
      const { error: persistError } = await db.from("mcp_operations").update({ status: failed ? "failed" : "completed", result, updated_at: new Date().toISOString() }).eq("id", data.id)
      if (persistError) console.error("[mcp-operation] Result persistence failed", data.id, persistError.code)
    } catch (error) {
      const { error: persistError } = await db.from("mcp_operations").update({ status: "failed", error: error instanceof Error ? error.message : "Operation failed", updated_at: new Date().toISOString() }).eq("id", data.id)
      if (persistError) console.error("[mcp-operation] Error persistence failed", data.id, persistError.code)
    }
  })()
  waitUntil(work)
  return { operationId: data.id, operationStatus: "running", status: "pending", retryAfterMs: 3000, guidance: "Call get_operation with this operationId. The work continues after this response. Reuse the idempotencyKey if retrying." }
}
