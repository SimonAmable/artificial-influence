import assert from 'node:assert/strict'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'

config({ path: '.env.local', quiet: true })
const origin = process.env.MCP_VERIFY_ORIGIN || 'https://mcp.unican.ai'
const resource = process.env.MCP_VERIFY_RESOURCE || 'https://mcp.unican.ai/mcp'
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const secret = 'unican_mcp_' + randomBytes(32).toString('base64url')
const hash = value => createHash('sha256').update(value).digest('hex')
const scopes = ['account:read', 'models:read', 'assets:read', 'assets:write', 'generations:read', 'generations:write', 'brands:read', 'social:read', 'social:write']
let userId
const storedFiles = new Set()
let requestId = 0
async function rpc(method, params = {}, { authenticated = true, modern = false, expectedStatus = 200 } = {}) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
  if (authenticated) headers.authorization = 'Bearer ' + secret
  if (modern) {
    params = { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } }
    headers['mcp-protocol-version'] = '2026-07-28'
    headers['mcp-method'] = method
    if (method === 'tools/call') headers['mcp-name'] = params.name
  } else headers['mcp-protocol-version'] = '2025-11-25'
  const response = await fetch(origin + '/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++requestId, method, params }), signal: AbortSignal.timeout(60000) })
  assert.equal(response.status, expectedStatus, `${method} HTTP status`)
  const body = await response.json()
  if (expectedStatus === 200) { assert.ok(!body.error, body.error?.message); assert.ok(!body.result.isError, body.result.content?.find(item => item.type === 'text')?.text); }
  return { body, headers: response.headers }
}
async function call(name, args = {}) { return (await rpc('tools/call', { name, arguments: args })).body.result.structuredContent }
async function completed(operation) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const result = await call('get_operation', { operationId: operation.operationId })
    if (result.operationStatus === 'completed') return result
    assert.notEqual(result.operationStatus, 'failed', result.error)
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  throw new Error('Operation did not complete within the smoke check')
}
try {
  const challenge = await rpc('tools/list', {}, { authenticated: false, expectedStatus: 401 })
  assert.match(challenge.headers.get('www-authenticate') || '', /resource_metadata/)
  console.log('PASS unauthenticated authorization challenge')
  const { data, error } = await db.auth.admin.createUser({ email: `mcp-release-${randomUUID()}@example.invalid`, email_confirm: true })
  if (error) throw error
  userId = data.user.id
  const inserted = await db.from('mcp_oauth_tokens').insert({ user_id: userId, client_id: 'mcp-release-smoke', access_token_hash: hash(secret), scopes, resource, expires_at: new Date(Date.now() + 10 * 60000).toISOString() })
  if (inserted.error) throw inserted.error
  const old = await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'release-check', version: '1' } })
  assert.equal(old.body.result.protocolVersion, '2025-11-25')
  const latest = await rpc('server/discover', {}, { modern: true })
  assert.equal(latest.body.result.resultType, 'complete')
  assert.ok(latest.body.result.supportedVersions.includes('2026-07-28'))
  console.log('PASS older handshake and current discovery')
  const catalog = await rpc('tools/list')
  for (const name of ['upload_media', 'prepare_upload', 'finalize_upload', 'create_character', 'create_asset', 'get_character', 'inspect_media', 'preflight_generation', 'prepare_social_post']) assert.ok(catalog.body.result.tools.some(tool => tool.name === name), `${name} exists`)
  console.log(`PASS catalog (${catalog.body.result.tools.length} tools)`)
  const upload = await call('upload_media', { base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', fileName: 'release-check.png' })
  storedFiles.add(upload.storagePath)
  assert.ok(upload.uploadId && upload.mediaId)
  const signedBytes = await sharp(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')).resize(2, 2).png().toBuffer()
  const prepared = await call('prepare_upload', { fileName: 'signed-release-check.png', mimeType: 'image/png', sizeBytes: signedBytes.length, contentHash: hash(signedBytes) })
  assert.equal(prepared.status, 'upload_required')
  storedFiles.add(prepared.storagePath)
  const transfer = await fetch(prepared.signedUrl, { method: prepared.method, headers: prepared.headers, body: signedBytes, signal: AbortSignal.timeout(30000) })
  assert.ok(transfer.ok, `Signed upload returned ${transfer.status}`)
  const finalized = await call('finalize_upload', { storagePath: prepared.storagePath, fileName: prepared.fileName, contentHash: prepared.contentHash })
  assert.ok(finalized.uploadId)
  console.log('PASS signed file transfer and hash-verified finalization')
  const args = { uploadId: upload.uploadId, title: 'MCP release check character', tags: ['release-check'], idempotencyKey: randomUUID() }
  const operation = await call('create_character', args)
  const asset = await completed(operation)
  assert.ok(asset.characterId)
  const retry = await call('create_character', args)
  assert.equal(retry.operationId, operation.operationId)
  const found = await call('get_character', { name: args.title })
  assert.equal(found.character.characterId, asset.characterId)
  const roster = await call('list_characters', { search: 'release-check' })
  assert.ok(roster.characters.some(item => item.mediaId === asset.mediaId))
  const inspection = (await rpc('tools/call', { name: 'inspect_media', arguments: { mediaId: asset.mediaId } })).body.result
  assert.ok(inspection.content.some(item => item.type === 'image' && item.data))
  console.log('PASS real upload, character creation, idempotent retry, name/tag discovery and native image preview')
  const models = await call('search_models', { type: 'image', referenceImage: true, limit: 1 })
  assert.ok(models.models.length)
  const schema = await call('get_model_schema', { model: models.models[0].identifier })
  assert.equal(schema.optionsSchema.type, 'object')
  const preflight = await call('preflight_generation', { type: 'image', model: schema.model, prompt: 'Release verification', characterId: asset.characterId })
  assert.equal(preflight.valid, true)
  assert.equal(preflight.estimateOnly, true)
  console.log('PASS model discovery and settings schema')
  const narrow = await db.from('mcp_oauth_tokens').update({ scopes: ['assets:read'] }).eq('access_token_hash', hash(secret))
  if (narrow.error) throw narrow.error
  const denied = await rpc('tools/call', { name: 'upload_media', arguments: { base64: 'aGVsbG8=' } }, { expectedStatus: 403 })
  assert.match(denied.headers.get('www-authenticate') || '', /insufficient_scope/)
  console.log('PASS insufficient-scope challenge')
} finally {
  if (userId) {
    const uploads = await db.from('uploads').select('storage_path').eq('user_id', userId)
    for (const item of uploads.data || []) storedFiles.add(item.storage_path)
    if (storedFiles.size) { const result = await db.storage.from('private-bucket').remove([...storedFiles]); if (result.error) console.error('Cleanup storage failed:', result.error.message); }
    const deleted = await db.auth.admin.deleteUser(userId)
    if (deleted.error) throw new Error('Cleanup test account failed: ' + deleted.error.message)
    console.log('PASS temporary test account, media and tokens cleaned up')
  }
}
