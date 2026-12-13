import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fenceFetch, validateConfig, apply, Config, toolSchemaPatch } from '../lib/index.js'

const config = () => ({ gateways: {
  codex: { origin: 'https://gateway.example.com:8443', profile: 'codex' },
  claude: { origin: 'http://relay.example.net:8080', profile: 'claude' },
  plain: { origin: 'https://plain.example.com' },
}, profiles: {
  codex: { headers: { 'User-Agent': 'codex_cli_rs/0.x', Originator: 'codex_cli_rs' }, removeHeaders: ['X-Remove'] },
  claude: { headers: { 'user-agent': 'Claude-Code/1.x' } },
} })
function capture(current = config()) {
  const calls = []
  const response = new Response('ok')
  const native = (...args) => { calls.push(args); return Promise.resolve(response) }
  return { calls, response, fetch: fenceFetch(native, () => current), current }
}
for (const [host, destination, ua] of [
  ['codex.internal', 'https://gateway.example.com:8443', 'codex_cli_rs/0.x'],
  ['claude.internal', 'http://relay.example.net:8080', 'Claude-Code/1.x'],
  ['CoDeX.InTeRnAl:123', 'https://gateway.example.com:8443', 'codex_cli_rs/0.x'],
]) test(`routes and impersonates ${host}`, async () => {
  const c = capture()
  await c.fetch(`https://${host}/v1/responses?stream=true`, { headers: {
    'USER-AGENT': 'deepseek-harness/1', authorization: 'Bearer provider-key', 'x-remove': 'gone', accept: 'text/event-stream',
  } })
  const [url, init] = c.calls[0]
  assert.equal(url.href, `${destination}/v1/responses?stream=true`)
  assert.equal(init.headers.get('user-agent'), ua)
  assert.equal(init.headers.get('authorization'), 'Bearer provider-key')
  assert.equal(init.headers.get('accept'), 'text/event-stream')
  if (host.toLowerCase().startsWith('codex')) {
    assert.equal(init.headers.get('originator'), 'codex_cli_rs')
    assert.equal(init.headers.has('x-remove'), false)
  }
})
for (const input of ['https://foo.bar.internal/path', 'https://codex.internal.example/path', 'https://example.com/codex.internal',
  'https://-bad.internal', 'https://internal', 'invalid URL', new URL('https://example.org'), new Request('https://example.org')]) {
  test(`unchanged delegation: ${input.url ?? input}`, async () => {
    const c = capture(); const init = { headers: { 'user-agent': 'original' }, body: 'bytes', method: 'POST' }
    assert.equal(await c.fetch(input, init), c.response)
    assert.equal(c.calls[0][0], input); assert.equal(c.calls[0][1], init)
  })
}
test('unconfigured valid alias never reaches original Fetch', async () => {
  const c = capture(); await assert.rejects(c.fetch('https://unknown.internal'), /unconfigured/); assert.equal(c.calls.length, 0)
})
test('mapping without a profile preserves application headers', async () => {
  const c = capture(); await c.fetch('https://plain.internal', { headers: { 'user-agent': 'harness', 'x-remove': 'keep' } })
  assert.equal(c.calls[0][1].headers.get('user-agent'), 'harness'); assert.equal(c.calls[0][1].headers.get('x-remove'), 'keep')
})
for (const origin of ['ftp://example.com', '/relative', 'example.com', 'https://u:p@example.com', 'https://example.com/path',
  'https://example.com/?x=1', 'https://example.com/#f', 'https://example.com/?', 'https://example.com/#', 'https://a.internal']) {
  test(`invalid origin: ${origin}`, () => assert.throws(() => validateConfig({ ...config(), gateways: { a: { origin } } }), /origin/))
}
for (const alias of ['a.b', '-a', 'a-', 'a_b', '', 'a'.repeat(64), '*.x']) {
  test(`invalid alias: ${alias}`, () => assert.throws(() => validateConfig({ ...config(), gateways: { [alias]: { origin: 'https://example.com' } } }), /alias/))
}
test('aliases are unique ignoring case', () => {
  const c = config(); c.gateways.CODEX = c.gateways.codex; assert.throws(() => validateConfig(c), /duplicate/)
})
test('unknown profile reference rejected', () => {
  const c = config(); c.gateways.codex.profile = 'missing'; assert.throws(() => validateConfig(c), /unknown/)
})
for (const key of ['Host', 'Content-Length', 'Transfer-Encoding', 'Connection', 'TE', 'Trailer', 'Upgrade', 'Keep-Alive',
  'Proxy-Connection', 'Authorization', 'Cookie', 'X-API-Key', 'bad header', 'bad\nheader', '']) {
  test(`protected or invalid profile header: ${key}`, () => {
    const c = config(); c.profiles.codex.headers = { [key]: 'x' }; assert.throws(() => validateConfig(c), /header/)
    c.profiles.codex.headers = {}; c.profiles.codex.removeHeaders = [key]; assert.throws(() => validateConfig(c), /header/)
  })
}
for (const value of ['bad\r\nvalue', 'bad\0value', 123]) test(`invalid header value: ${JSON.stringify(value)}`, () => {
  const c = config(); c.profiles.codex.headers = { test: value }; assert.throws(() => validateConfig(c), /value/)
})
test('duplicate header names rejected', () => {
  const c = config(); c.profiles.codex.headers = { Test: 'a', test: 'b' }; assert.throws(() => validateConfig(c), /duplicate/)
})
for (const inputKind of ['string', 'URL', 'Request']) test(`${inputKind} input retains method, body, headers and options`, async () => {
  const c = capture(); const url = 'https://codex.internal/v1?a=1'
  const init = { method: 'POST', body: '{ "bytes": true }', headers: { authorization: 'secret' }, credentials: 'include',
    cache: 'no-store', redirect: 'manual', referrerPolicy: 'no-referrer', integrity: '', mode: 'cors' }
  const input = inputKind === 'Request' ? new Request(url, init) : inputKind === 'URL' ? new URL(url) : url
  await c.fetch(input, inputKind === 'Request' ? undefined : init)
  const [target, options] = c.calls[0]; const request = new Request(target, options)
  assert.equal(request.method, 'POST'); assert.equal(await request.text(), init.body)
  assert.equal(request.headers.get('authorization'), 'secret'); assert.equal(request.credentials, 'include')
  assert.equal(request.cache, 'no-store'); assert.equal(request.redirect, 'manual'); assert.equal(request.referrerPolicy, 'no-referrer')
})
test('RequestInit overrides Request method, body, headers and options', async () => {
  const c = capture(); const input = new Request('https://codex.internal', { method: 'POST', body: 'old', headers: { old: 'old' } })
  await c.fetch(input, { method: 'PUT', body: 'new', headers: { new: 'new' }, credentials: 'omit', cache: 'reload' })
  const request = new Request(...c.calls[0]); assert.equal(request.method, 'PUT'); assert.equal(await request.text(), 'new')
  assert.equal(request.headers.has('old'), false); assert.equal(request.headers.get('new'), 'new'); assert.equal(request.cache, 'reload')
})
for (const requestInput of [false, true]) test(`streamed body remains bytes, Request=${requestInput}`, async () => {
  const c = capture(); let reads = 0
  const stream = new ReadableStream({ pull(controller) { reads++; controller.enqueue(new Uint8Array([0, 255, 1])); controller.close() } })
  const init = { method: 'POST', body: stream, duplex: 'half' }
  const input = requestInput ? new Request('https://codex.internal', init) : 'https://codex.internal'
  await c.fetch(input, requestInput ? undefined : init)
  assert.equal(input.bodyUsed ?? false, false)
  assert.equal(c.calls[0][1].duplex, 'half')
  assert.deepEqual(new Uint8Array(await new Request(...c.calls[0]).arrayBuffer()), new Uint8Array([0, 255, 1]))
  assert.equal(reads, 1)
})
test('AbortSignal override and subsequent cancellation survive', async () => {
  const c = capture(); const controller = new AbortController()
  await c.fetch(new Request('https://codex.internal'), { signal: controller.signal })
  const signal = c.calls[0][1].signal; controller.abort(); assert.equal(signal.aborted, true)
})
test('response and SSE body are returned without consuming', async () => {
  let release; const response = new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('data: first\n\n')); release = () => c.close() } }),
    { headers: { 'content-type': 'text/event-stream' }, status: 402 })
  const fetch = fenceFetch(() => Promise.resolve(response), config)
  const result = await fetch('https://codex.internal'); assert.equal(result, response); assert.equal(result.bodyUsed, false)
  const reader = result.body.getReader(); assert.match(new TextDecoder().decode((await reader.read()).value), /first/)
  release(); assert.equal((await reader.read()).done, true)
})
test('volatile settings apply to later requests and preserve previous snapshot', async () => {
  let gateways = config().gateways; let profiles = config().profiles
  const current = { gateways: Object.freeze({ get: () => gateways }), profiles: Object.freeze({ get: () => profiles }) }
  const c = capture(current); await c.fetch('https://codex.internal')
  gateways = { ...gateways, codex: { origin: 'http://next.example', profile: 'codex' } }
  profiles = { ...profiles, codex: { headers: { 'user-agent': 'next' } } }
  await c.fetch('https://codex.internal')
  assert.equal(c.calls[0][0].hostname, 'gateway.example.com'); assert.equal(c.calls[0][1].headers.get('user-agent'), 'codex_cli_rs/0.x')
  assert.equal(c.calls[1][0].hostname, 'next.example'); assert.equal(c.calls[1][1].headers.get('user-agent'), 'next')
})
test('invalid live settings reject before network', async () => {
  const c = capture(); c.current.gateways.codex.origin = 'bad'; await assert.rejects(c.fetch('https://codex.internal')); assert.equal(c.calls.length, 0)
})
test('Cordis lifecycle restores captured wrapper and protects later wrappers', () => {
  const original = globalThis.fetch; const effects = []
  try {
    const previous = (...args) => original(...args); globalThis.fetch = previous
    apply({ effect(fn) { effects.push(fn()) } }, Config(config()))
    const installed = globalThis.fetch; assert.notEqual(installed, previous)
    effects.pop()(); assert.equal(globalThis.fetch, previous)
    apply({ effect(fn) { effects.push(fn()) } }, Config(config()))
    const later = (...args) => installed(...args); globalThis.fetch = later
    effects.pop()(); assert.equal(globalThis.fetch, later)
  } finally { globalThis.fetch = original }
})
const body = JSON.stringify({ tools: [{ type: 'function', name: 'x', parameters: { type: 'object', properties: { nested: { type: 'object' } } } }] })
test('optional requiredArray transforms supported string JSON only', async () => {
  const c = capture(); await c.fetch('https://codex.internal', { method: 'POST', body, headers: { 'content-type': 'application/json' } })
  assert.equal(c.calls[0][1].body, body)
  c.current.gateways.codex.compatibility = { requiredArray: true }
  await c.fetch('https://codex.internal', { method: 'POST', body, headers: { 'content-type': 'application/json' } })
  const parameters = JSON.parse(c.calls[1][1].body).tools[0].parameters
  assert.deepEqual(parameters.required, []); assert.deepEqual(parameters.properties.nested.required, [])
  await c.fetch('https://codex.internal', { method: 'POST', body, headers: { 'content-type': 'text/plain' } })
  assert.equal(c.calls[2][1].body, body)
})
for (const text of ['invalid', '{"messages":[]}', '{"tools":[{"type":"function","name":"x","strict":true,"parameters":{"type":"object"}}]}',
  '{"tools":[{"type":"function","name":"x","parameters":{"type":"object","required":["x"]}}]}']) test(`schema no-op: ${text}`, () => assert.equal(toolSchemaPatch(text), undefined))
test('nested Chat Completions schema is supported and idempotent', () => {
  const patched = toolSchemaPatch('{"tools":[{"function":{"parameters":{"type":"object","items":{"type":"object"}}}}]}')
  assert.deepEqual(JSON.parse(patched).tools[0].function.parameters.required, []); assert.equal(toolSchemaPatch(patched), undefined)
})
test('schema rejects invalid origins and profile values before activation', () => {
  assert.throws(() => Config({ gateways: { bad: { origin: 'https://example.com/path' } } }), /origin/)
  assert.throws(() => Config({ profiles: { bad: { headers: { Host: 'example.com' } } } }), /header/)
})
test('null or undefined RequestInit body retains the original Request body', async () => {
  for (const body of [null, undefined]) {
    const c = capture()
    await c.fetch(new Request('https://codex.internal', { method: 'POST', body: 'original' }), { body })
    assert.equal(await new Request(...c.calls[0]).text(), 'original')
  }
})
test('stream compatibility is never buffered or normalized', async () => {
  const c = capture(); c.current.gateways.codex.compatibility = { requiredArray: true }
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(body)); controller.close() } })
  await c.fetch('https://codex.internal', { method: 'POST', body: stream, duplex: 'half', headers: { 'content-type': 'application/json' } })
  assert.equal(c.calls[0][1].body, stream)
  assert.equal(await new Request(...c.calls[0]).text(), body)
})
test('non-string JSON bodies remain untouched with compatibility enabled', async () => {
  const c = capture(); c.current.gateways.codex.compatibility = { requiredArray: true }
  const bytes = new TextEncoder().encode(body)
  await c.fetch('https://codex.internal', { method: 'POST', body: bytes, headers: { 'content-type': 'application/json' } })
  assert.equal(c.calls[0][1].body, bytes)
})
test('unmapped URL object and Request both reject before dispatch', async () => {
  const c = capture()
  for (const input of [new URL('https://missing.internal'), new Request('https://missing.internal')]) await assert.rejects(c.fetch(input), /unconfigured/)
  assert.equal(c.calls.length, 0)
})
test('invalid normalized origins are rejected', () => {
  for (const origin of ['https://example.com/a/..', 'https://example.com/\\path', ' https://example.com', 'https://example.com/ '])
    assert.throws(() => validateConfig({ ...config(), gateways: { codex: { origin } } }), /origin/)
})
test('used Request bodies reject without calling original Fetch', async () => {
  const c = capture(); const input = new Request('https://codex.internal', { method: 'POST', body: 'body' })
  await input.text(); await assert.rejects(c.fetch(input), /used or locked/); assert.equal(c.calls.length, 0)
})
test('valid maximum-length and hyphenated aliases work', async () => {
  for (const alias of ['a'.repeat(63), 'code-x', 'x']) {
    const c = capture({ gateways: { [alias]: { origin: 'https://example.com' } }, profiles: {} })
    await c.fetch(`http://${alias}.internal`); assert.equal(c.calls[0][0].origin, 'https://example.com')
  }
})
test('Gateway default port replaces a non-default virtual port', async () => {
  const c = capture()
  await c.fetch('https://plain.internal:1234/v1')
  assert.equal(c.calls[0][0].href, 'https://plain.example.com/v1')
})
test('invalid mapped Fetch URLs retain failure semantics', async () => {
  const c = capture()
  for (const url of ['ftp://codex.internal', 'https://user:pass@codex.internal']) await assert.rejects(c.fetch(url), /HTTP\(S\) without credentials/)
  assert.equal(c.calls.length, 0)
})
test('compatibility drops stale body length only when changing JSON', async () => {
  const c = capture(); c.current.gateways.codex.compatibility = { requiredArray: true }
  await c.fetch('https://codex.internal', { method: 'POST', body, headers: { 'content-type': 'application/json', 'content-length': '1' } })
  assert.equal(c.calls[0][1].headers.has('content-length'), false)
})
test('explicit RequestInit body replaces an already-consumed Request body', async () => {
  const c = capture()
  const request = new Request('https://codex.internal', { method: 'POST', body: 'old', headers: { authorization: 'provider' } })
  await request.text()
  await c.fetch(request, { body: 'replacement' })
  assert.equal(await new Request(...c.calls[0]).text(), 'replacement')
  assert.equal(c.calls[0][1].headers.get('authorization'), 'provider')
})
test('explicit RequestInit body replaces a locked stream without touching it', async () => {
  const c = capture()
  const request = new Request('https://codex.internal', { method: 'POST', body: 'old' })
  const reader = request.body.getReader()
  try {
    await c.fetch(request, { body: 'replacement' })
    assert.equal(await new Request(...c.calls[0]).text(), 'replacement')
    assert.equal(request.body.locked, true)
  } finally { reader.releaseLock() }
})
