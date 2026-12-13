import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveGatewayAddress } from '../client/gateway-address.js'
import { validateConfig } from '../lib/config.js'

test('pasted AgentRouter API address resolves to an origin and separate virtual Provider URL', () => {
  assert.deepEqual(resolveGatewayAddress('ps.air-outer.com/v1', 'agentrouter'), {
    origin: 'https://ps.air-outer.com', pathname: '/v1', providerBaseURL: 'https://agentrouter.internal/v1',
  })
})
test('explicit scheme, port and API prefix are preserved in the appropriate fields', () => {
  assert.deepEqual(resolveGatewayAddress(' http://localhost:8080/api/v1/ ', 'LOCAL'), {
    origin: 'http://localhost:8080', pathname: '/api/v1/', providerBaseURL: 'https://local.internal/api/v1/',
  })
})
test('root origins remain unchanged and bare hostnames use HTTPS', () => {
  assert.equal(resolveGatewayAddress('https://gateway.example.com', 'cli').origin, 'https://gateway.example.com')
  assert.equal(resolveGatewayAddress('gateway.example.com', 'cli').origin, 'https://gateway.example.com')
})
for (const value of ['', '/relative', 'ftp://example.com/v1', 'https:///example.com/v1',
  'https://user:pass@example.com/v1', 'https://@example.com/v1', 'example.com/v1?token=private',
  'example.com/v1?', 'example.com/v1#fragment', 'example.com/v1#', 'https://cli.internal/v1',
  'https://example.com\\v1', 'example.com:bad/v1'])
  test(`reject unsafe pasted Gateway address ${value.replace(/private|pass/g, 'redacted')}`, () => assert.throws(() => resolveGatewayAddress(value, 'cli')))
test('direct YAML/runtime configuration still rejects hostname/path input', () => {
  assert.throws(() => validateConfig({ gateways: { agentrouter: { origin: 'ps.air-outer.com/v1' } }, profiles: {} }), /invalid Gateway origin/)
  assert.throws(() => validateConfig({ gateways: { agentrouter: { origin: 'https://ps.air-outer.com/v1' } }, profiles: {} }), /invalid Gateway origin/)
})
test('the complete HTTPS origin and surrounding pasted whitespace are accepted by the editor', () => {
  for (const address of ['https://ps.air-outer.com', ' https://ps.air-outer.com ', '\nhttps://ps.air-outer.com/\n']) {
    const resolved = resolveGatewayAddress(address, 'agentrouter')
    assert.equal(resolved.origin, 'https://ps.air-outer.com')
    assert.equal(validateConfig({ gateways: { agentrouter: { origin: resolved.origin } }, profiles: {} }).size, 1)
  }
})
test('strict runtime errors identify the actual origin problem', () => {
  for (const [origin, reason] of [['ps.air-outer.com/v1', /scheme and hostname/],
    ['https://ps.air-outer.com ', /surrounding whitespace/], ['https://ps.air-outer.com/v1', /Provider baseURL/]]) {
    assert.throws(() => validateConfig({ gateways: { agentrouter: { origin } }, profiles: {} }), reason)
  }
})
