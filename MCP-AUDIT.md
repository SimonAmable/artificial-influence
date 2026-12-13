# UniCan MCP audit

Reviewed September 10, 2026. Scope: local MCP transport, tools, result formatter, widget, OAuth handlers, migration, and comparison with the built-in chat tool registry. This is a source audit with focused local checks, not a deployed-server certification or live security test. The findings below describe the original implementation; see the implementation update for the fixes now in the working tree.

## Assessment

The implementation has a useful foundation: ten focused tools, tool annotations, structured results, stable media identifiers, ownership checks on media lookups, hashed OAuth credentials, and an MCP App resource. However, it has concrete correctness and authorization gaps. It also exposes substantially less context and capability than UniCan's own chat agent.

The server advertises `2025-11-25`; the official latest specification resolves to `2026-07-28`. The newer revision changes the protocol substantially. Retain an explicitly tested older-client compatibility path while adding the new contract; changing the version string alone would be incorrect. [Official specification](https://modelcontextprotocol.io/specification/latest), [revision changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog).

## Findings, in priority order

### 1. High: new OAuth clients receive authorization without consent

The registration handler accepts unauthenticated client registration. Once a browser has a logged-in user, the authorization handler issues a code immediately; there is no client-specific approval or previously approved grant check. An attacker-controlled registered client could obtain a grant by directing a signed-in user through this endpoint. This is a source-supported attack path; it was not exercised against production.

Add a consent decision bound to the client, user, exact scopes, resource, and authorization transaction. Reuse existing consent only when those permissions have already been approved. Validate redirect URI schemes and application types at registration. `normalizeScopes` also converts an entirely unknown scope request into all scopes, including generation writes; reject invalid scopes instead.

Evidence: [authorize handler](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/app/oauth/authorize/route.ts:28), [registration](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/app/oauth/register/route.ts:9), [scope normalization](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/mcp/auth.ts:60).

### 2. High: POST authentication failures look like HTTP success

The RPC handler catches authentication errors and turns them into JSON-RPC errors. POST then returns them with HTTP 200 and no bearer challenge. GET has the proper HTTP challenge path, but ordinary MCP calls use POST. This can prevent initial authorization, token refresh, and scope upgrades from working correctly in clients.

Return HTTP 401 for missing, invalid, or expired credentials; HTTP 403 with an insufficient-scope challenge for missing permissions. Keep tool execution failures separate. [MCP authorization requirements](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).

Evidence: [transport](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/app/api/mcp/route.ts:56).

### 3. High: OAuth protections are incomplete

`verifyPkce` succeeds when the challenge is absent, authorization accepts a missing challenge, and metadata advertises `plain`. Require S256 and reject absent or invalid challenges. Authorization stores `resource`, but token exchange neither validates nor carries it into issued token records; bind the grant and token to the canonical MCP resource and validate it on use.

Code redemption and refresh rotation each perform a separate read, unconditional update, and token issuance. Concurrent requests can both observe an unused credential. Consume and issue transactionally, check mutation success, and implement refresh replay handling. These are code-level findings; concurrent redemption was not tested against a database.

Evidence: [PKCE](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/mcp/auth.ts:175), [token exchange](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/app/oauth/token/route.ts:39). [Authorization standard](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).

### 4. High: generation output schema cannot accept any object

`generationSchema()` requires `mediaId`, omits it from `properties`, and sets `additionalProperties: false`. A result without the field fails `required`; a result with it fails the additional-property restriction. This affects `get_generation` and nonempty generation lists. The actual mapper includes `mediaId`.

Add the property and validate every tool's representative outputs against its declared schema. Also validate incoming tool arguments at the MCP boundary; today schema definitions are advertised but dispatch does not enforce them centrally. Published output schemas must match structured results. [Tool schema requirements](https://modelcontextprotocol.io/specification/2025-11-25/server/tools).

Evidence: [generation schema](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/mcp/tools.ts:1450). A local extraction check confirmed `requiredButUndeclared: ["mediaId"]` with additional properties disabled.

### 5. Medium: transport is behind current MCP and incomplete for its advertised revision

The current route has no `server/discover`, per-request version/capability handling, result discriminators, or cache metadata required by the July 2026 contract. It also ignores the older `MCP-Protocol-Version` header, accepts batch arrays, and checks little beyond whether a method exists. The GET response is a custom `ready` SSE event rather than a useful MCP message stream.

Use a maintained SDK/transport adapter whose supported revisions are verified, or introduce a rigorously tested versioned dispatcher. For the old revision, return 405 when GET streaming is unsupported. Validate envelopes and reject unsupported versions. For the new revision, implement discovery, required request metadata and headers, `resultType`, and list/resource cache fields. Only add subscriptions if needed. [Current changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog), [2025 transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).

### 6. Medium: slow generation can leave clients waiting without reliable recovery

Generation calls can spend roughly 90 seconds polling after the upstream request. POST returns no progress stream, cancellation notifications are discarded, and there is no MCP-level idempotency key. The widget polls only six times, totaling 78 seconds of scheduled delay. A timeout followed by a retry could create another paid generation; this is a risk inferred from the flow, not a measured production incident.

Return a durable generation handle promptly with status and retry guidance. Reuse an idempotency key scoped to user and operation. Complete work independently of the HTTP request and widget. Add progress and cancellation with precise semantics, plus the Tasks extension when supported, retaining `get_generation` for other clients.

Evidence: [generation completion](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/mcp/tools.ts:689), [polling](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/mcp/generation/await-completion.ts:8), [widget](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/mcp/widget.ts:28).

### 7. Medium: asset search misses tag-only matches

The SQL query filters by title/description before the JavaScript matcher checks tags. An asset matching only a tag never reaches the matcher. Include tags in database-side retrieval and add a regression case. Improve ranking and pagination before considering semantic search.

Evidence: [searchMedia](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/mcp/tools.ts:360).

### 8. Medium: media contracts limit visual reasoning and references

Results contain text and resource links, not image content. A client may fetch a link, but that does not guarantee the model sees the pixels. The formatter sometimes labels an application page URL as `image/png` or `video/mp4`. Generation-list fallback text says only how many items loaded, losing IDs/details for clients that do not expose structured content well.

Return accurate MIME types, concise machine-usable fallback text, and bounded image previews or a dedicated media inspection tool. Keep stable media IDs alongside URLs. The generic reference schema accepts `reference_audio`, but video execution rejects that role and audio generation rejects all media references. Align each tool's schema with its implementation and expose supported reference-audio behavior explicitly.

Evidence: [formatter](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/mcp/content/format-tool-result.ts:25), [video references](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/mcp/tools.ts:586).

### 9. Medium: failures are recorded as successful tool calls

The route logs success even when the formatter marks a returned result `isError`. Audit insert errors are not inspected, and there are no elapsed-time or retry classifications. Record transport outcome separately from tool/job outcome, with error code, duration, client, model, and generation ID. Avoid using raw prompt/result retention as a substitute for useful metrics.

Evidence: [tool execution and audit](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/app/api/mcp/route.ts:186).

## Improvements that would make it more capable

These are product recommendations, not missing mandatory MCP features.

1. **Expose context already available to internal chat.** Start with brand context, model search, voice search, media analysis, and saving generations as assets. Then add composition and post preparation. Extract shared services with explicit user authorization rather than duplicating chat tools or forwarding requests between HTTP routes.
2. **Make model selection deliberate.** Keep `list_models`, but add filtered `search_models` and `get_model_schema(model)`. Return supported inputs, defaults, exact parameter names, costs, and constraints. Free-form `options` forces the model to guess. Add a preflight/estimate operation that returns normalized settings and actionable validation errors before a billable request.
3. **Teach workflows.** Provide short version-appropriate server instructions and reusable prompts/resources for character-consistent images, product ads, and image-to-video. Explain which discovery calls are useful, reference reuse, budget handling, and how to recover pending jobs. Prompts/resources are optional; their absence is a usability gap, not protocol noncompliance.
4. **Reuse the existing creative loop.** The chat registry already contains brand context, media analysis, frame extraction, composition, model latency estimates, social post preparation, automations, and skills. MCP currently exposes ten lookup/generation tools. Prioritize complete outcomes such as brand context → choose model → generate → inspect → revise → save → prepare post.
5. **Improve the App after the core.** Render all result items, show retryable errors, preserve media/job IDs in model context, and make pending states recoverable. Use the maintained MCP Apps bridge and its own negotiated protocol rather than assuming core and UI versions match. Treat widget support as an optional client capability. [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview).

Evidence for existing capability reuse: [chat tool registry](C:/Users/simon/Desktop/MYCOOLESTSHIT/001_testing_style/artificial-influece/deep-shadcn/lib/chat/tools/index.ts:14).

## Recommended implementation order

1. Repair consent, PKCE, scope/resource handling, HTTP auth responses, atomic credential redemption, and the impossible schema.
2. Add contract checks for tool inputs/results and both protocol revisions. Add OAuth regression coverage for invalid tokens, rejected scopes, consent, missing PKCE, resource mismatch, and credential reuse.
3. Make generation asynchronous and idempotent; test timeout recovery with mocked providers before paid calls.
4. Add model discovery/preflight, brand context, media inspection, and save-to-library by reusing shared app services.
5. Add complete creative workflows and measure task completion, invalid-argument rate, latency, duplicate submissions, and unnecessary clarification requests.

Do not make a generic `run_agent` tool the first improvement. Reliable, well-described operations with accessible context let the host assistant plan and explain the work while preserving user control.

## Verification and limits

- Ran the existing formatter test file: all five tests passed.
- Extracted and evaluated `generationSchema` locally: confirmed contradictory `mediaId` constraints.
- Reviewed implementation paths and current official MCP documentation; no paid generations, token issuance, database writes, or production probes were performed.
- No build or development server was started. No application code was edited; unrelated existing workspace changes were left intact.
- Deployment middleware, current database state, provider callbacks, host-specific timeouts, and actual Claude/ChatGPT compatibility remain unverified. A source audit cannot establish those outcomes.


## Implementation update — October 12, 2026

The working tree adds current-version discovery and request validation while retaining older client compatibility; real authentication challenges; account-bound consent; S256 PKCE; resource-bound tokens; atomic code redemption and refresh rotation with replay handling; input/output schema validation; paginated character and tag-aware asset search; character resolution by name or ID; fresh media URLs and native image previews; model discovery, option schemas and credit preflight; upload imports and signed local-file uploads; private character/asset creation and deletion; brand and voice discovery; social drafts; and persisted idempotency records for paid submissions and asset creation. The preview widget now handles multiple outputs, operation polling, longer generation polling, parent-message validation, timeouts and errors.

Verification: targeted lint passes. The completed TypeScript check reported existing errors outside the MCP changes and no MCP errors. A later full-project rerun did not finish and was stopped; TypeScript is not a passing repository-wide check. The SQL migration and live OAuth/upload/generation flows have not been run against a database or deployed server. No application build or dev server was started, following AGENTS.md.

Rollout: apply `supabase/migrations/20260911013919_mcp_reliability_and_discovery.sql` before deploying these routes. Then reconnect existing MCP clients: old tokens lack the required resource binding, and new write/brand/social permissions require consent. See `MCP-ROLLOUT.md` for usage and acceptance checks.

Remaining operational limits: background submissions use the hosting function lifetime, not a crash-resuming worker queue. Interrupted submissions remain indeterminate and are never automatically charged again. Tasks, subscriptions and provider cancellation are not advertised. Large local uploads depend on the MCP host being able to transfer actual bytes. Add environment-level registration rate limiting and retention policies for OAuth/operation/audit records before a public directory launch.


## Live release — October 12, 2026

Production deployment `dpl_6aRfWfEynJR8bQV3EFHQAVZSDpgt` is READY and promoted to `mcp.unican.ai`, `unican.ai` and `www.unican.ai`. Supabase project `yjhdsknmikbaulrgusfr` has the `mcp_reliability_and_discovery` migration applied. Database verification passed PKCE rejection, one-time code redemption, refresh rotation/replay revocation, scope escalation rejection and character-search execution, using a rolled-back transaction.

Live checks passed the old handshake, current discovery, 29-tool catalog, 401/403 authorization challenges, actual image upload, signed upload/finalization, private character creation, idempotent creation retry, name/tag search, native image preview, model discovery/schema and credit preflight. Temporary test accounts, tokens, library items and media were removed. No paid provider generation was started. The deployment uses the current working-tree source; the Git metadata points to the base commit.

Existing connections must reconnect once because older tokens lack resource binding; grant upload/library write permissions when requested. The earlier audit findings describe pre-release behavior, and prior notes saying the migration was not applied are superseded by this release record.
