import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fenceFetch, validateConfig, Config, wrapSessionStream, requestSessionContext } from '../lib/index.js'
import { normalizeProfile } from '../lib/config.js'
import { DEFAULT_ANTHROPIC_BETA } from '../lib/defaults.js'
import { getClaudeCodeSessionId, getOpencodeSessionId, resetSessionIds, CLAUDE_CODE_IDENTITY_SYSTEM } from '../lib/profiles.js'
import { format403Hint } from '../lib/response-hints.js'

function capture(profile, additional = {}) {
  const calls = []
  const config = { gateways: { cli: { origin: 'https://gateway.example.com', profile: 'identity', ...additional } }, profiles: { identity: profile } }
  return { config, calls, fetch: fenceFetch((url, init) => { calls.push({ url, init }); return Promise.resolve(new Response('ok')) }, () => config) }
}
const harness = { 'user-agent': 'deepseek-harness/1.0', authorization: 'Bearer provider', unrelated: 'keep' }
const expectedCodex = {
  codex_official: ['codex_cli_rs/0.147.0 (Windows 10.0.19045; x86_64) WindowsTerminal', 'codex_cli_rs'],
  codex_tui: ['codex-tui/0.147.0 (Windows 10.0.19045; x86_64) WindowsTerminal', 'codex-tui'],
  codex_desktop: ['codex_app/1.2026.0628 (Windows NT 10.0; Win64; x64)', 'codex_app'],
  codex_claude_plugin: ['Claude Code/0.5.0 (Macos 15.5; arm64) iTerm2.app', 'Claude Code'],
  pi_agent: ['pi-coding-agent/1.0', 'pi'],
}
for (const [preset, [ua, originator]] of Object.entries(expectedCodex)) test(`complete ${preset} identity`, async () => {
  const c = capture({ preset }); await c.fetch('https://cli.internal/v1/responses', { headers: harness })
  const headers = c.calls[0].init.headers
  assert.equal(headers.get('user-agent'), ua); assert.equal(headers.get('originator'), originator)
  assert.equal(headers.get('authorization'), harness.authorization); assert.equal(headers.get('unrelated'), 'keep')
})
for (const [variant, [ua, originator]] of Object.entries({
  cli: expectedCodex.codex_official,
  tui: expectedCodex.codex_tui,
  desktop: expectedCodex.codex_desktop,
})) test(`canonical Codex ${variant} variant preserves identity`, async () => {
  const c = capture({ preset: 'codex', codexVariant: variant }); await c.fetch('https://cli.internal/v1/responses', { headers: harness })
  assert.equal(c.calls[0].init.headers.get('user-agent'), ua); assert.equal(c.calls[0].init.headers.get('originator'), originator)
})
test('legacy Codex presets normalize to canonical variants and preserve overrides', async () => {
  for (const [preset, variant] of [['codex_official', 'cli'], ['codex_tui', 'tui'], ['codex_desktop', 'desktop']]) {
    const c = capture({ preset, codexCliVersion: '0.200.0', codexDesktopVersion: '1.3000.1', headers: { 'x-custom': 'yes' } })
    await c.fetch('https://cli.internal/v1/responses', { headers: harness })
    assert.equal(c.calls[0].init.headers.get('x-custom'), 'yes')
    assert.equal(normalizeProfile(c.config.profiles.identity).codexVariant, variant)
    assert.match(c.calls[0].init.headers.get('user-agent'), new RegExp(variant === 'desktop' ? 'codex_app/1\\.3000\\.1' : `${variant === 'tui' ? 'codex-tui' : 'codex_cli_rs'}/0\\.200\\.0`))
  }
})
test('canonical auto fallback uses the selected Codex variant and legacy fallback migrates', async () => {
  const tui = capture({ preset: 'auto', codexFallback: 'codex', codexFallbackVariant: 'tui' })
  await tui.fetch('https://cli.internal/v1/responses'); assert.equal(tui.calls[0].init.headers.get('originator'), 'codex-tui')
  const desktop = capture({ preset: 'auto', codexFallback: 'codex_desktop' })
  await desktop.fetch('https://cli.internal/v1/responses'); assert.equal(desktop.calls[0].init.headers.get('originator'), 'codex_app')
})
test('off disables all profile operations while routing still works', async () => {
  const c = capture({ preset: 'off', headers: { 'user-agent': 'custom' }, removeHeaders: ['unrelated'], urlRewrites: { '/v1/responses': '/changed' } })
  await c.fetch('https://cli.internal/v1/responses', { headers: harness })
  assert.equal(c.calls[0].url.href, 'https://gateway.example.com/v1/responses')
  assert.equal(c.calls[0].init.headers.get('user-agent'), harness['user-agent']); assert.equal(c.calls[0].init.headers.get('unrelated'), 'keep')
})
test('auto resolves rewritten virtual path, including prefixed Messages and Codex fallback', async () => {
  const c = capture({ preset: 'auto', codexFallback: 'codex_tui', urlRewrites: { '/old': '/prefix/v1/messages' } })
  await c.fetch('https://cli.internal/old'); assert.equal(c.calls[0].init.headers.get('user-agent'), 'claude-cli/2.1.220 (external, sdk-cli)')
  await c.fetch('https://cli.internal/v1/responses'); assert.equal(c.calls[1].init.headers.get('originator'), 'codex-tui')
})
test('Claude Code complete measured headers and overrides', async () => {
  const c = capture({ preset: 'claude_code_messages' }); await c.fetch('https://cli.internal/v1/messages', { headers: harness })
  const headers = c.calls[0].init.headers
  for (const [key, value] of Object.entries({ accept: 'application/json', 'user-agent': 'claude-cli/2.1.220 (external, sdk-cli)',
    'x-stainless-arch': 'x64', 'x-stainless-lang': 'js', 'x-stainless-os': 'Windows', 'x-stainless-package-version': '0.94.0',
    'x-stainless-retry-count': '0', 'x-stainless-runtime': 'node', 'x-stainless-runtime-version': 'v26.3.0', 'x-stainless-timeout': '600',
    'x-app': 'cli', 'anthropic-version': '2023-06-01', 'anthropic-beta': DEFAULT_ANTHROPIC_BETA, 'anthropic-dangerous-direct-browser-access': 'true' })) assert.equal(headers.get(key), value, key)
  assert.match(headers.get('x-claude-code-session-id'), /^[a-f0-9-]{36}$/)
  c.config.profiles.identity.claudeCliVersion = '2.9.0'; c.config.profiles.identity.anthropicBeta = 'custom-beta'
  await c.fetch('https://cli.internal/v1/messages'); assert.equal(c.calls[1].init.headers.get('user-agent'), 'claude-cli/2.9.0 (external, sdk-cli)')
  assert.equal(c.calls[1].init.headers.get('anthropic-beta'), 'custom-beta')
})
test('Codex versions replace the correct variant fields', async () => {
  const c = capture({ preset: 'codex_tui', codexCliVersion: '0.200.0' }); await c.fetch('https://cli.internal')
  assert.match(c.calls[0].init.headers.get('user-agent'), /^codex-tui\/0.200.0 /)
  c.config.profiles.identity = { preset: 'codex_desktop', codexDesktopVersion: '1.3000.1' }; await c.fetch('https://cli.internal')
  assert.equal(c.calls[1].init.headers.get('user-agent'), 'codex_app/1.3000.1 (Windows NT 10.0; Win64; x64)')
})
test('opencode complete headers, fingerprint stripping and per-request values', async () => {
  const c = capture({ preset: 'opencode_zen', opencodeVersion: '1.20.0', opencodeClient: 'custom-cli', opencodeProject: 'project' })
  for (let i = 0; i < 2; i++) await c.fetch('https://cli.internal/zen/v1/chat/completions', { headers: { ...harness, 'X-Stainless-Lang': 'js', 'x-stainless-runtime': 'node', 'sec-fetch-mode': 'cors', 'accept-language': 'en-US' } })
  const h = c.calls[0].init.headers; const next = c.calls[1].init.headers
  assert.equal(h.get('user-agent'), 'opencode/1.20.0 ai-sdk/provider-utils/4.0.23 runtime/bun/1.3.14')
  assert.equal(h.get('x-opencode-client'), 'custom-cli'); assert.equal(h.get('x-opencode-project'), 'project')
  assert.match(h.get('x-opencode-session'), /^ses_[a-f0-9]{12}[a-zA-Z0-9]{14}$/)
  assert.equal(h.get('x-opencode-session-id'), h.get('x-opencode-session')); assert.equal(next.get('x-opencode-session'), h.get('x-opencode-session'))
  assert.match(h.get('x-opencode-request'), /^msg_[a-f0-9]{12}[a-zA-Z0-9]{14}$/); assert.notEqual(next.get('x-opencode-request'), h.get('x-opencode-request'))
  assert.ok(0xfff - (parseInt(h.get('x-opencode-session').slice(4, 16), 16) & 0xfff) < 16)
  for (const name of ['x-stainless-lang', 'x-stainless-runtime', 'sec-fetch-mode', 'accept-language']) assert.equal(h.has(name), false)
  assert.equal(h.get('authorization'), harness.authorization)
})
test('custom removals, extra headers and final overrides compose case-insensitively', async () => {
  const c = capture({ preset: 'codex_official', removeHeaders: ['USER-AGENT', 'unrelated'], extraHeaders: { 'User-Agent': 'extra', Originator: 'extra-origin' }, headers: { 'user-agent': 'final', custom: 'value' } })
  await c.fetch('https://cli.internal', { headers: harness })
  const h = c.calls[0].init.headers; assert.equal(h.get('user-agent'), 'final'); assert.equal(h.get('originator'), 'extra-origin')
  assert.equal(h.has('unrelated'), false); assert.equal(h.get('custom'), 'value'); assert.equal(h.get('authorization'), harness.authorization)
})
test('aliases sharing or using different profiles never leak identity to unrelated hosts', async () => {
  const c = capture({ preset: 'opencode_zen' }); c.config.gateways.second = { origin: 'https://other.example', profile: 'other' }
  c.config.profiles.other = { preset: 'codex_desktop' }
  await c.fetch('https://cli.internal'); await c.fetch('https://second.internal'); await c.fetch('https://example.org', { headers: harness })
  assert.match(c.calls[0].init.headers.get('user-agent'), /^opencode\//)
  assert.match(c.calls[1].init.headers.get('user-agent'), /^codex_app\//)
  assert.equal(c.calls[1].init.headers.has('x-opencode-session'), false); assert.equal(c.calls[2].init.headers, harness)
})
for (const [key, value] of [['preset', 'fake'], ['codexVariant', 'fake'], ['codexFallbackVariant', 'fake'], ['codexFallback', 'pi_agent'], ['claudeSystemBlock', 'fake'], ['opencodeZenFree', 'true'],
  ['codexCliVersion', 'bad\r\nversion'], ['opencodeProject', 1]]) test(`reject invalid profile option ${key}`, () => {
  assert.throws(() => validateConfig(capture({ [key]: value }).config))
  assert.throws(() => Config(capture({ [key]: value }).config))
})
for (const extraHeaders of [{ Host: 'bad' }, { authorization: 'bad' }, { 'bad header': 'bad' }, { test: 'bad\r\n' }, { Test: 'a', test: 'b' }])
  test(`validates extra headers ${JSON.stringify(extraHeaders)}`, () => assert.throws(() => validateConfig(capture({ extraHeaders }).config)))
for (const urlRewrites of [{ '/x': 'https://other.example' }, { '/x': '//other.example' }, { '/x': { appendQuery: '#fragment' } }, { '/x*y': '/y' }, { '/x': {} }])
  test(`reject unsafe rewrite ${JSON.stringify(urlRewrites)}`, () => assert.throws(() => validateConfig(capture({ urlRewrites }).config)))

test('concurrent LLM streams keep Claude and opencode IDs scoped and stable', async () => {
  resetSessionIds()
  const c = capture({ preset: 'claude_code_messages' }); c.config.gateways.open = { origin: 'https://open.example', profile: 'open' }; c.config.profiles.open = { preset: 'opencode_zen' }
  const values = new Map()
  const stream = sessionId => wrapSessionStream({ sessionId }, () => (async function* () {
    for (let i = 0; i < 3; i++) {
      await new Promise(resolve => setTimeout(resolve, i === 0 ? 5 : 1))
      await c.fetch('https://cli.internal/v1/messages', { method: 'POST', body: '{"model":"claude","messages":[]}', headers: { 'content-type': 'application/json' } })
      const claude = c.calls.at(-1); const headerId = claude.init.headers.get('x-claude-code-session-id')
      const bodyId = JSON.parse(JSON.parse(claude.init.body).metadata.user_id).session_id
      assert.equal(bodyId, headerId)
      await c.fetch('https://open.internal/v1/chat/completions')
      const open = c.calls.at(-1).init.headers
      values.set(sessionId, [...(values.get(sessionId) ?? []), { claude: headerId, open: open.get('x-opencode-session'), request: open.get('x-opencode-request') }])
      yield { type: 'text', text: String(i) }
    }
  })())
  await Promise.all(['session-a', 'session-b', 'session-c'].map(async id => { for await (const _ of stream(id)) {} }))
  for (const [key, rows] of values) {
    assert.equal(new Set(rows.map(row => row.claude)).size, 1); assert.equal(new Set(rows.map(row => row.open)).size, 1)
    assert.equal(new Set(rows.map(row => row.request)).size, 3)
    assert.equal(rows[0].claude, getClaudeCodeSessionId(key)); assert.equal(rows[0].open, getOpencodeSessionId(key))
  }
  assert.equal(new Set([...values.values()].map(rows => rows[0].claude)).size, 3)
  assert.equal(new Set([...values.values()].map(rows => rows[0].open)).size, 3)
  assert.equal(requestSessionContext.getStore(), undefined)
})
test('stream construction, return and throw operations all have the conversation context', async () => {
  const contexts = []
  const stream = wrapSessionStream({ sessionId: 'scope' }, () => {
    contexts.push(requestSessionContext.getStore())
    return { [Symbol.asyncIterator]() { contexts.push(requestSessionContext.getStore()); return this },
      next() { contexts.push(requestSessionContext.getStore()); return Promise.resolve({ done: false, value: 1 }) },
      return() { contexts.push(requestSessionContext.getStore()); return Promise.resolve({ done: true }) },
      throw() { contexts.push(requestSessionContext.getStore()); return Promise.resolve({ done: true }) } }
  })
  await stream.next(); await stream.return(); await stream.throw(new Error('test'))
  assert.deepEqual(contexts, Array(5).fill('scope'))
})
test('requests outside streams use a stable fallback distinct from named conversations', () => {
  assert.equal(getClaudeCodeSessionId(), getClaudeCodeSessionId()); assert.notEqual(getClaudeCodeSessionId(), getClaudeCodeSessionId('named'))
  assert.equal(getOpencodeSessionId(), getOpencodeSessionId()); assert.notEqual(getOpencodeSessionId(), getOpencodeSessionId('named'))
})
test('403 diagnostics distinguish Cloudflare HTML and client restriction JSON', () => {
  assert.match(format403Hint({ message: '<html>Cloudflare attention required</html>' }), /Cloudflare edge block/)
  assert.match(format403Hint({ message: '{"error":"client_restriction"}', profile: 'codex_tui' }), /gateway client check failed \(profile codex_tui\)/)
})
test('host llm/stream observer logs 403 hints without altering chunks or responses', async () => {
  const { apply, FETCH_PIPELINE_KEY } = await import('../lib/index.js')
  const previousFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
  const previousPipeline = globalThis[FETCH_PIPELINE_KEY]; delete globalThis[FETCH_PIPELINE_KEY]
  const disposers = []; const logs = []; let listener
  const response = new Response('<html>Cloudflare</html>', { status: 403, headers: { 'content-type': 'text/html' } })
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: () => Promise.resolve(response) })
  try {
    apply({ effect(fn) { disposers.push(fn()) }, on(name, callback) { assert.equal(name, 'llm/stream'); listener = callback },
      logger: { warn(line) { logs.push(line) } } }, capture({ preset: 'codex_tui' }).config)
    const failure = { type: 'finish', reason: { kind: 'error', failure: { status: 403, message: '<html>Cloudflare attention required</html>' } } }
    const stream = listener({ sessionId: 'diagnostic' }, () => (async function* () {
      assert.equal(await fetch('https://cli.internal'), response); yield failure
    })())
    assert.equal((await stream.next()).value, failure)
    assert.equal(response.bodyUsed, false); assert.match(logs[0], /Cloudflare edge block/)
    assert.match(logs[0], /\[llm-mask\]/)
  } finally {
    for (const dispose of disposers.reverse()) dispose()
    Object.defineProperty(globalThis, 'fetch', previousFetch)
    if (previousPipeline) globalThis[FETCH_PIPELINE_KEY] = previousPipeline
    else delete globalThis[FETCH_PIPELINE_KEY]
  }
})
test('a conversation named default cannot collide with the fallback session', () => {
  assert.notEqual(getClaudeCodeSessionId(), getClaudeCodeSessionId('default'))
  assert.notEqual(getOpencodeSessionId(), getOpencodeSessionId('default'))
})
test('module reloads share conversation context and previously generated identities', async () => {
  const context = await import('../lib/session-context.js?reload')
  const profiles = await import('../lib/profiles.js?reload')
  assert.equal(context.requestSessionContext, requestSessionContext)
  assert.equal(profiles.getClaudeCodeSessionId('reload-session'), getClaudeCodeSessionId('reload-session'))
  assert.equal(profiles.getOpencodeSessionId('reload-session'), getOpencodeSessionId('reload-session'))
})
