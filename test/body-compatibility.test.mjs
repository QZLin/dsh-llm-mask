import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fenceFetch } from '../lib/index.js'
import { CLAUDE_CODE_IDENTITY_SYSTEM } from '../lib/profiles.js'
import { isOpencodeFreeModel } from '../lib/opencode-zen.js'

function pipeline(profile, compatibility = {}) {
  const calls = []
  const fetch = fenceFetch((url, init) => { calls.push({ url, init }); return Promise.resolve(new Response()) }, () => ({
    gateways: { cli: { origin: 'https://gateway.example', profile: 'cli', compatibility } }, profiles: { cli: profile },
  }))
  return { calls, fetch, send: (payload, path = '/v1/messages') => fetch(`https://cli.internal${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '1' }, body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  }) }
}
test('Claude identity block, existing prompt and metadata are preserved', async () => {
  const c = pipeline({ preset: 'claude_code_messages' })
  await c.send({ model: 'claude', messages: [], system: 'Original prompt', metadata: { other: 'keep' } })
  const body = JSON.parse(c.calls[0].init.body)
  assert.deepEqual(body.system, [{ type: 'text', text: CLAUDE_CODE_IDENTITY_SYSTEM }, { type: 'text', text: 'Original prompt' }])
  const user = JSON.parse(body.metadata.user_id); assert.equal(user.account_uuid, ''); assert.equal(user.device_id.length, 64)
  assert.equal(user.session_id, c.calls[0].init.headers.get('x-claude-code-session-id')); assert.equal(body.metadata.other, 'keep')
  assert.equal(c.calls[0].init.headers.has('content-length'), false)
})
test('Claude billing block preserves exact version format', async () => {
  const c = pipeline({ preset: 'claude_code_messages', claudeCliVersion: '2.9.0', claudeSystemBlock: 'billing' })
  await c.send({ model: 'claude', messages: [] })
  assert.equal(JSON.parse(c.calls[0].init.body).system[0].text, 'x-anthropic-billing-header\ncc_version=2.9.0.0; cc_entrypoint=sdk-cli')
})
for (const system of [CLAUDE_CODE_IDENTITY_SYSTEM, [{ type: 'text', text: CLAUDE_CODE_IDENTITY_SYSTEM }],
  'x-anthropic-billing-header\ncc_version=2.1.220.0; cc_entrypoint=sdk-cli', [{ type: 'text', text: 'x-anthropic-billing-header\ncc_entrypoint=sdk-cli' }]])
  test(`Claude existing signal has no duplicate or byte rewrite: ${JSON.stringify(system)}`, async () => {
    const c = pipeline({ preset: 'claude_code_messages' }); const body = JSON.stringify({ model: 'claude', messages: [], system, metadata: { user_id: 'explicit' } }, null, 2)
    await c.send(body); assert.equal(c.calls[0].init.body, body); assert.equal(c.calls[0].init.headers.get('content-length'), '1')
  })
for (const [payload, path] of [[{ model: 'gpt', messages: [] }, '/v1/chat/completions'], [{ model: 'gpt', input: [] }, '/v1/messages'],
  [{ messages: [] }, '/v1/messages'], [{ model: 'claude', messages: 'bad' }, '/v1/messages'], ['not JSON', '/v1/messages']])
  test(`non-Anthropic or invalid body stays untouched ${JSON.stringify(payload)}`, async () => {
    const c = pipeline({ preset: 'claude_code_messages' }); const body = typeof payload === 'string' ? payload : JSON.stringify(payload)
    await c.send(body, path); assert.equal(c.calls[0].init.body, body)
  })
test('opencode free tier appends stubs and rewrites only path, preserving user tools', async () => {
  const c = pipeline({ preset: 'opencode_zen', opencodeZenFree: true }, { requiredArray: true })
  const tool = { type: 'function', function: { name: 'real-tool', parameters: { type: 'object', properties: {} } } }
  await c.send({ model: 'vendor/gpt-free', messages: [], tools: [tool] }, '/zen/v1/chat/completions?stream=true')
  const call = c.calls[0]; assert.equal(call.url.href, 'https://gateway.example/inference/v1/chat/completions?stream=true')
  const body = JSON.parse(call.init.body); assert.equal(body.stream, true)
  assert.deepEqual(body.tools.map(tool => tool.function.name), ['real-tool', 'bash', 'read'])
  assert.deepEqual(body.tools[0].function.parameters.required, []); assert.deepEqual(body.tools[1].function.parameters.required, ['command'])
  assert.deepEqual(body.tools[2].function.parameters.required, ['filePath']); assert.match(body.tools[1].function.description, /Never call this tool/)
  assert.equal(call.init.headers.has('content-length'), false)
})
test('opencode existing bash/read tools retain their schema and are not duplicated', async () => {
  const c = pipeline({ preset: 'opencode_zen', opencodeZenFree: true })
  const tools = ['bash', 'read'].map(name => ({ type: 'function', function: { name, parameters: { type: 'object', required: ['custom'] } } }))
  await c.send({ model: 'big-pickle', messages: [], stream: true, tools }, '/zen/v1/chat/completions')
  assert.deepEqual(JSON.parse(c.calls[0].init.body).tools, tools)
})
for (const [profile, model, path] of [[{ preset: 'opencode_zen', opencodeZenFree: true }, 'paid-model', '/zen/v1/chat/completions'],
  [{ preset: 'opencode_zen' }, 'gpt-free', '/zen/v1/chat/completions'], [{ preset: 'codex_official', opencodeZenFree: true }, 'gpt-free', '/zen/v1/chat/completions'],
  [{ preset: 'opencode_zen', opencodeZenFree: true }, 'gpt-free', '/v1/responses']])
  test(`Zen no-op ${profile.preset}, ${model}, ${path}`, async () => {
    const c = pipeline(profile); const body = JSON.stringify({ model, messages: [] }, null, 2)
    await c.send(body, path); assert.equal(c.calls[0].init.body, body); assert.equal(c.calls[0].url.pathname, path)
  })
test('Zen /zen/go retains its special path', async () => {
  const c = pipeline({ preset: 'opencode_zen', opencodeZenFree: true })
  await c.send({ model: 'gpt-free', messages: [] }, '/zen/go/v1/chat/completions')
  assert.equal(c.calls[0].url.pathname, '/zen/go/v1/chat/completions')
})
test('free model detection preserves upstream suffix and known IDs', () => {
  for (const model of ['x-free', 'vendor/X-FREE', 'big-pickle', 'vendor/grok-code']) assert.equal(isOpencodeFreeModel(model), true)
  for (const model of ['paid', 'free-model']) assert.equal(isOpencodeFreeModel(model), false)
})
test('preset body transformation supports exact typed-array views and never consumes streamed Request', async () => {
  const c = pipeline({ preset: 'claude_code_messages' })
  const encoded = new TextEncoder().encode('JUNK{"model":"claude","messages":[]}TAIL')
  await c.fetch('https://cli.internal/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: encoded.subarray(4, -4) })
  assert.equal(JSON.parse(c.calls[0].init.body).system[0].text, CLAUDE_CODE_IDENTITY_SYSTEM)
  const stream = new ReadableStream({ start(controller) { controller.enqueue(encoded); controller.close() } })
  const request = new Request('https://cli.internal/v1/messages', { method: 'POST', body: stream, duplex: 'half', headers: { 'content-type': 'application/json' } })
  await c.fetch(request); assert.equal(request.bodyUsed, false); assert.equal(c.calls[1].init.body, request.body)
})
test('path/query rewrite composes with Claude identity and requiredArray', async () => {
  const c = pipeline({ preset: 'auto', urlRewrites: { '/old': { path: '/v1/messages', appendQuery: 'beta=true' } } }, { requiredArray: true })
  await c.send({ model: 'claude', messages: [], tools: [{ type: 'function', name: 'tool', parameters: { type: 'object' } }] }, '/prefix/old?existing=true')
  const call = c.calls[0]; assert.equal(call.url.href, 'https://gateway.example/v1/messages?existing=true&beta=true')
  const body = JSON.parse(call.init.body); assert.deepEqual(body.tools[0].parameters.required, []); assert.equal(body.system[0].text, CLAUDE_CODE_IDENTITY_SYSTEM)
})
test('prefix path rewrite preserves query and custom-only profiles support rewrites', async () => {
  const c = pipeline({ urlRewrites: { '/prefix/*': { appendQuery: 'new=1' } }, headers: { identity: 'custom' } })
  await c.send('{}', '/prefix/x?original=1'); assert.equal(c.calls[0].url.href, 'https://gateway.example/prefix/x?original=1&new=1')
  assert.equal(c.calls[0].init.headers.get('identity'), 'custom')
})
