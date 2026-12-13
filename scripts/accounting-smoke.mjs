// Optional integration test. Point DSH_TRAFFIC_ACCOUNTING_DIR at a built installation
// with @deepseek-ai/dsh-http-proxy available. No production dependency is added.
import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { fenceFetch } from '../lib/index.js'

const installation = process.env.DSH_TRAFFIC_ACCOUNTING_DIR
if (!installation) throw Error('Set DSH_TRAFFIC_ACCOUNTING_DIR to a built dsh-traffic-accounting installation.')
const requireFromInstallation = createRequire(path.join(installation, 'package.json'))
const { getGlobalDispatcher } = requireFromInstallation('undici')
const { apply } = await import(pathToFileURL(path.join(installation, 'lib/index.js')))
const temporary = mkdtempSync(path.join(os.tmpdir(), 'llm-mask-smoke-'))
const previousHome = os.homedir
os.homedir = () => temporary
const disposers = []
let route
const ctx = { baseDir: installation, logger: { info() {}, warn: console.warn },
  effect(fn) { const dispose = fn(); disposers.push(dispose); return dispose },
  webServer: { register(definition) { route = definition; return () => {} } },
  inject() { return () => {} },
}
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
const origin = http.createServer((req, res) => res.end('origin'))
const upstream = http.createServer((req, res) => res.end('upstream'))
const bridge = http.createServer((req, res) => route.handler(req, res))
let token = ''
let port
const call = (action, body) => new Promise((resolve, reject) => {
  const request = http.request({ hostname: '127.0.0.1', port, path: `/clash-verge/api/${action}`,
    method: body ? 'POST' : 'GET', agent: false,
    headers: { 'content-type': 'application/json', 'x-clash-verge-token': token } }, response => {
      let data = ''; response.on('data', chunk => { data += chunk }); response.on('end', () => {
        try { const result = JSON.parse(data); assert.equal(response.statusCode, 200); token = result.token ?? token; resolve(result) }
        catch (error) { reject(error) }
      })
    })
  request.on('error', reject); request.end(body ? JSON.stringify(body) : undefined)
})
try {
  const originPort = await listen(origin); const upstreamPort = await listen(upstream)
  await apply(ctx); port = await listen(bridge)
  assert.equal((await call('state')).proxy.policy, 'installed')
  await call('config', { upstream: `http://127.0.0.1:${upstreamPort}` })
  const original = globalThis.fetch
  const wrapped = fenceFetch(original, () => ({ gateways: {
    local: { origin: `http://127.0.0.1:${originPort}` },
    public: { origin: 'http://gateway.example.com' },
  }, profiles: {} }))
  for (const mode of ['off', 'direct', 'external', 'global']) {
    await call('mode', { mode })
    const routed = mode === 'external' || mode === 'global'
    const dispatcher = getGlobalDispatcher()
    const response = await wrapped(`http://${routed ? 'public' : 'local'}.internal/v1`)
    assert.equal(await response.text(), routed ? 'upstream' : 'origin')
    assert.equal(globalThis.fetch, original)
    assert.equal(getGlobalDispatcher(), dispatcher)
    const view = await call('state')
    if (routed) {
      assert.ok(view.stats.hosts.some(row => row.host === 'gateway.example.com'))
      assert.ok(view.stats.byMode[mode].req > 0)
      assert.ok(!view.stats.hosts.some(row => row.host.endsWith('.internal')))
    }
    console.log(`PASS ${mode}: rewritten Gateway uses existing transport policy`)
  }
  console.log('PASS accounting: gateway.example.com is recorded by dsh-traffic-accounting')
} finally {
  for (const dispose of disposers.reverse()) if (typeof dispose === 'function') await dispose()
  for (const server of [bridge, upstream, origin]) {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  }
  os.homedir = previousHome; rmSync(temporary, { recursive: true, force: true })
}
