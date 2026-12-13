# MCP rollout and usage

Apply `supabase/migrations/20260911013919_mcp_reliability_and_discovery.sql` before deploying the updated application. It adds resource-bound tokens, transactional token exchange, tag-aware asset search, operation tracking and audit timings. It requires the existing MCP OAuth, assets, uploads and generations tables. The migration has not been applied or verified against a live database in this session.

Set `MCP_BASE_URL` to the canonical public origin that serves `/mcp`. Keep login, OAuth resume and authorization on that origin so the host-only continuation cookie survives login. Verify the private upload bucket exists, supports the advertised file size, and permits the service role to issue signed upload URLs. Custom media storage domains must also be declared in the widget CSP.

Reconnect existing clients after deployment. Old tokens have no resource binding and are intentionally rejected. Request only needed permissions, including `assets:write` for uploads and library changes, `brands:read` for brand context, and `social:read`/`social:write` for connected accounts and drafts. Consent shows the connected account and requested access.

## Character workflow

1. Call `get_account` if the wrong account is suspected.
2. Call `get_character` with a saved name. Choose a returned ID if several people match. `list_characters` searches names, descriptions and tags; follow `pagination.nextOffset`.
3. Use `inspect_media` to see the saved reference, `search_models` to find compatible models, and `get_model_schema` for settings.
4. Call `preflight_generation`, then `generate_image` or `generate_video` with `characterId` and a fresh `idempotencyKey` for this intended request.
5. Poll `get_operation`. Once a generation ID exists, poll `get_generation`. Reuse the original key for retries; a new key starts new work.

## Upload and save workflow

- Downloadable HTTPS file: call `upload_media` with `sourceUrl`.
- Small file: call `upload_media` with actual base64 bytes, up to 2 MB.
- Larger local file: calculate its SHA-256 and call `prepare_upload` with filename, MIME type, size and hash. PUT actual bytes to the returned signed URL with the supplied headers, then call `finalize_upload`. Maximum advertised size is 100 MB.
- Save the returned `uploadId` using `create_character` for an image face, or `create_asset` for another library item. Both require an `idempotencyKey`; poll `get_operation` for the saved result.
- A remote server cannot read local filesystem paths. Hosts without file-transfer capabilities need an accessible HTTPS file URL.

Uploads are private, signature-checked and deduplicated. Finalization validates ownership and SHA-256. Saved IDs remain usable when signed URLs expire; `get_media` refreshes access. Deleting an asset removes its library entry and preserves underlying media that other work may reference.

## Acceptance checks after deployment

- Authorize a new client: verify account, consent, cancellation, S256 enforcement, invalid scopes and exact redirect matching. Repeat with an expired token and a token missing a tool permission; expect HTTP 401/403 and a bearer challenge.
- Exercise both an older client handshake and the current discovery protocol. Invalid schemas, batches, unsupported versions and mismatched headers must return protocol errors.
- Find an older saved character by name and by tag, including beyond the first page. Verify another account's IDs cannot be resolved.
- Upload a real image by URL and signed upload, save a character, and find it again. Reject a private-network URL, mismatched hash and foreign storage path.
- Submit one paid request twice with the same key: verify one operation and one provider submission. Different arguments with that key must fail. Verify completed and failed results are audited correctly.
- Review a multi-output image/video result in the widget and in a text-only client. Prepare a social draft and confirm it remains a draft.

Background execution uses the hosting function lifetime. Operation records survive, but an interrupted submission is not automatically resumed; check history before creating new paid work. This server does not advertise provider cancellation, Tasks or subscriptions.


## Live release — October 12, 2026

Production deployment `dpl_6aRfWfEynJR8bQV3EFHQAVZSDpgt` is READY and promoted to `mcp.unican.ai`, `unican.ai` and `www.unican.ai`. Supabase project `yjhdsknmikbaulrgusfr` has the `mcp_reliability_and_discovery` migration applied. Database verification passed PKCE rejection, one-time code redemption, refresh rotation/replay revocation, scope escalation rejection and character-search execution, using a rolled-back transaction.

Live checks passed the old handshake, current discovery, 29-tool catalog, 401/403 authorization challenges, actual image upload, signed upload/finalization, private character creation, idempotent creation retry, name/tag search, native image preview, model discovery/schema and credit preflight. Temporary test accounts, tokens, library items and media were removed. No paid provider generation was started. The deployment uses the current working-tree source; the Git metadata points to the base commit.

Existing connections must reconnect once because older tokens lack resource binding; grant upload/library write permissions when requested. The earlier audit findings describe pre-release behavior, and prior notes saying the migration was not applied are superseded by this release record.
