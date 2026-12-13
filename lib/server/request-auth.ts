import type { NextRequest } from "next/server"

import { getMcpEndpointUrl, McpAuthError, requireMcpAuth, type McpScope } from "@/lib/mcp/auth"
import { getUserBanError } from "@/lib/server/require-active-user"
import { createClient } from "@/lib/supabase/server"
import { createSupabaseBearerClient } from "@/lib/supabase/bearer"
import { createServiceRoleClient } from "@/lib/supabase/service-role"

export async function getAuthenticatedRequestContext(
  request: NextRequest,
  mcpScopes: McpScope[] = [],
) {
  const authorization = request.headers.get("authorization") || ""

  if (/^Bearer\s+unican_mcp_/i.test(authorization)) {
    const serviceRole = createServiceRoleClient()
    if (!serviceRole) {
      throw new Error("MCP auth requires SUPABASE_SERVICE_ROLE_KEY")
    }

    try {
      if (!mcpScopes.length) throw new McpAuthError("This endpoint is not available to MCP connections", 403)
      const mcpAuth = await requireMcpAuth(request.headers, mcpScopes, getMcpEndpointUrl(new URL(request.url)))
      const banError = await getUserBanError(serviceRole, mcpAuth.user.id)
      if (banError) {
        return {
          supabase: serviceRole,
          user: null,
          mcpAuth,
          error: banError,
        }
      }

      return {
        supabase: serviceRole,
        user: mcpAuth.user,
        mcpAuth,
        error: null,
      }
    } catch (error) {
      return {
        supabase: serviceRole,
        user: null,
        mcpAuth: null,
        error: error instanceof Error ? error : new Error("Invalid MCP bearer token"),
      }
    }
  }

  const bearerMatch = authorization.match(/^Bearer\s+(\S+)$/i)
  if (bearerMatch && !bearerMatch[1].startsWith("unican_mcp_")) {
    const accessToken = bearerMatch[1]
    const supabase = createSupabaseBearerClient(accessToken)
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser(accessToken)

    if (error || !user) {
      return {
        supabase,
        user: null,
        mcpAuth: null,
        error: error ?? new Error("Unauthorized"),
      }
    }

    const banError = await getUserBanError(supabase, user.id)
    if (banError) {
      return {
        supabase,
        user: null,
        mcpAuth: null,
        error: banError,
      }
    }

    return {
      supabase,
      user,
      mcpAuth: null,
      error: null,
    }
  }

  const supabase = await createClient()
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  if (error || !user) {
    return {
      supabase,
      user: null,
      mcpAuth: null,
      error,
    }
  }

  const banError = await getUserBanError(supabase, user.id)
  if (banError) {
    return {
      supabase,
      user: null,
      mcpAuth: null,
      error: banError,
    }
  }

  return {
    supabase,
    user,
    mcpAuth: null,
    error: null,
  }
}
