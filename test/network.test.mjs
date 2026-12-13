import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { fenceFetch } from '../lib/index.js'
import { readFileSync } from 'node:fs'

test('native Fetch sends rewritten Gateway and streamed upload; abort and SSE survive', async () => {
  const seen = []
  const server = createServer(async (req, res) => {
    if (req.url === '/wait') return
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    seen.push({ host: req.headers.host, ua: req.headers['user-agent'], auth: req.headers.authorization,
      path: req.url, method: req.method, body: Buffer.concat(chunks) })
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: first\n\n')
    setTimeout(() => res.end('data: last\n\n'), 30)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  const wrapped = fenceFetch(globalThis.fetch, () => ({ gateways: { codex: { origin, profile: 'cli' } },
    profiles: { cli: { headers: { 'user-agent': 'cli/1' } } } }))
  try {
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array([0, 255, 10])); c.close() } })
    const response = await wrapped(new Request('https://codex.internal/v1?stream=true', {
      method: 'POST', body: stream, duplex: 'half', headers: { authorization: 'Bearer key', 'user-agent': 'harness' },
    }))
    assert.equal(response.bodyUsed, false)
    const reader = response.body.getReader(); assert.match(new TextDecoder().decode((await reader.read()).value), /first/)
    let tail = ''; while (true) { const next = await reader.read(); if (next.done) break; tail += new TextDecoder().decode(next.value) }
    assert.match(tail, /last/)
    assert.deepEqual(seen[0], { host: new URL(origin).host, ua: 'cli/1', auth: 'Bearer key', path: '/v1?stream=true', method: 'POST', body: Buffer.from([0, 255, 10]) })
    const controller = new AbortController(); const pending = wrapped('https://codex.internal/wait', { signal: controller.signal })
    controller.abort(); await assert.rejects(pending, { name: 'AbortError' })
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
})
test('core has no private transport, dispatcher, proxy environment or provider ownership', () => {
  const source = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /node:https?|undici|setGlobalDispatcher|process\.env|directFetch|llm-pi-ai|claimRelayRoute/)
})
