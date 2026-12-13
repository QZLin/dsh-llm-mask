import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerFetchMiddleware, ensureFetchPipeline, FETCH_PIPELINE_KEY, apply, Config } from '../lib/index.js'

const config = { gateways: { cli: { origin: 'https://gateway.example', profile: 'cli' } }, profiles: { cli: { preset: 'opencode_zen' } } }
async function fixture(run) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch')
  const previous = globalThis[FETCH_PIPELINE_KEY]
  delete globalThis[FETCH_PIPELINE_KEY]
  const calls = []; const native = (input, init) => { calls.push({ input, init }); return Promise.resolve(new Response('ok')) }
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: native })
  const disposers = []
  const register = entry => { const dispose = registerFetchMiddleware(entry); disposers.push(dispose); return dispose }
  const ctx = { effect(fn) { const dispose = fn(); disposers.push(dispose); return dispose } }
  try { await run({ calls, native, register, disposers, ctx }) }
  finally {
    for (const dispose of disposers.reverse()) dispose()
    Object.defineProperty(globalThis, 'fetch', descriptor)
    if (previous) globalThis[FETCH_PIPELINE_KEY] = previous
    else delete globalThis[FETCH_PIPELINE_KEY]
  }
}
const tracing = (name, priority, trace) => ({ name, priority, middleware: async ({ input, init, next }) => { trace.push(name); return next(input, init) } })
test('deterministic priorities and same-priority registration order', () => fixture(async ({ register }) => {
  const trace = []
  register(tracing('later', 20, trace)); register(tracing('early', 1, trace)); register(tracing('same', 20, trace))
  await fetch('https://example.com'); assert.deepEqual(trace, ['early', 'later', 'same'])
}))
test('duplicate registration replaces middleware; stale disposer cannot remove replacement', () => fixture(async ({ register }) => {
  const trace = []
  const dispose = register(tracing('same', 1, trace)); register({ name: 'same', priority: 1, middleware: async args => { trace.push('replacement'); return args.next(args.input, args.init) } })
  dispose(); await fetch('https://example.com'); assert.deepEqual(trace, ['replacement']); assert.equal(ensureFetchPipeline().middlewares.length, 1)
}))
test('all registrations dispose safely and captured original Fetch is restored', () => fixture(async ({ native, register }) => {
  const dispose = register({ name: 'test', priority: 1, middleware: args => args.next(args.input, args.init) })
  assert.equal(ensureFetchPipeline().getUnderlyingFetch(), native)
  dispose(); assert.equal(globalThis.fetch, native)
}))
test('earlier wrapper is captured and receives only the real Gateway hostname', () => fixture(async ({ native, calls, ctx }) => {
  const seen = []; const before = (input, init) => { seen.push(new URL(input).hostname); return native(input, init) }
  globalThis.fetch = before; apply(ctx, Config(config)); await fetch('https://cli.internal/v1')
  assert.deepEqual(seen, ['gateway.example']); assert.equal(calls[0].init.headers.get('x-opencode-client'), 'cli')
}))
test('later wrapper around captured Pipeline is preserved without recursion or duplicate identity', () => fixture(async ({ calls, ctx, disposers }) => {
  apply(ctx, Config(config)); const captured = globalThis.fetch
  let wraps = 0; const later = (input, init) => { wraps++; return captured(input, init) }
  globalThis.fetch = later; await fetch('https://cli.internal/v1')
  assert.equal(wraps, 1); assert.equal(calls.length, 1); assert.equal(new URL(calls[0].input).hostname, 'gateway.example')
  const request = calls[0].init.headers.get('x-opencode-request'); assert.match(request, /^msg_/)
  disposers.pop()(); assert.equal(globalThis.fetch, later)
  await fetch('https://example.com'); assert.equal(wraps, 2); assert.equal(calls.length, 2)
}))
test('later plain Fetch replacement remains the network implementation', () => fixture(async ({ ctx }) => {
  apply(ctx, Config(config)); const seen = []
  globalThis.fetch = (input, init) => { seen.push({ input, init }); return Promise.resolve(new Response('replacement')) }
  assert.equal(await (await fetch('https://cli.internal')).text(), 'replacement')
  assert.equal(new URL(seen[0].input).hostname, 'gateway.example')
}))
test('defineProperty replacement is never overwritten on disposal', () => fixture(async ({ ctx, disposers }) => {
  apply(ctx, Config(config)); const later = () => Promise.resolve(new Response('later'))
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: later })
  disposers.pop()(); assert.equal(globalThis.fetch, later)
}))
test('a new registration adopts a defineProperty replacement', () => fixture(async ({ ctx, register }) => {
  apply(ctx, Config(config)); const seen = []
  const later = input => { seen.push(new URL(input).hostname); return Promise.resolve(new Response()) }
  Object.defineProperty(globalThis, 'fetch', { configurable: true, writable: true, value: later })
  register({ name: 'other', priority: 2, middleware: args => args.next(args.input, args.init) })
  await fetch('https://cli.internal'); assert.deepEqual(seen, ['gateway.example'])
}))
test('plugin reload replaces stable names and old disposer leaves new registration active', () => fixture(async ({ calls, ctx, disposers }) => {
  apply(ctx, Config(config)); const oldDispose = disposers[0]
  const changed = structuredClone(config); changed.profiles.cli = { preset: 'codex_tui' }
  apply(ctx, Config(changed)); oldDispose(); await fetch('https://cli.internal')
  assert.equal(ensureFetchPipeline().middlewares.length, 7); assert.equal(calls[0].init.headers.get('originator'), 'codex-tui')
}))
test('other middleware header, path and body edits compose with the selected Profile', () => fixture(async ({ calls, ctx, register }) => {
  const custom = structuredClone(config); custom.profiles.cli = { preset: 'codex_official' }; custom.gateways.cli.compatibility = { requiredArray: true }
  apply(ctx, Config(custom))
  register({ name: 'other-headers-body', priority: 7.5, middleware: ({ input, init, next }) => {
    assert.equal(new URL(input).hostname, 'cli.internal')
    const url = new URL(input); url.pathname = '/changed'
    return next(url, { ...init, headers: new Headers([...init.headers, ['extra', 'preserved']]),
      body: '{"tools":[{"type":"function","name":"x","parameters":{"type":"object"}}]}' })
  } })
  await fetch('https://cli.internal/v1', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })
  assert.equal(new URL(calls[0].input).href, 'https://gateway.example/changed')
  assert.equal(calls[0].init.headers.get('extra'), 'preserved'); assert.equal(calls[0].init.headers.get('originator'), 'codex_cli_rs')
  assert.deepEqual(JSON.parse(calls[0].init.body).tools[0].parameters.required, [])
}))
test('legacy dsh-custom-header identity is suppressed both before and after integration', () => fixture(async ({ calls, ctx, register, disposers }) => {
  let legacy = 0
  const old = { name: 'dsh-custom-header-header-inject', priority: 7, middleware: args => { legacy++; return args.next(args.input, args.init) } }
  register(old); apply(ctx, Config(config)); await fetch('https://cli.internal')
  assert.equal(legacy, 0); assert.equal(calls.length, 1)
  register({ ...old }); await fetch('https://cli.internal'); await fetch('https://example.org')
  assert.equal(legacy, 0)
  // Remove only llm-mask's seven stages. The standalone legacy middleware resumes.
  disposers[1](); await fetch('https://example.org'); assert.equal(legacy, 1)
}))
test('existing upstream symbol state is upgraded rather than creating an independent Pipeline', () => fixture(async ({ native, ctx, calls }) => {
  let underlying = native
  const existing = { getUnderlyingFetch: () => underlying, setUnderlyingFetch: next => { underlying = next }, middlewares: [], installed: false }
  globalThis[FETCH_PIPELINE_KEY] = existing
  apply(ctx, Config(config)); assert.equal(ensureFetchPipeline(), existing)
  await fetch('https://cli.internal'); assert.equal(new URL(calls[0].input).hostname, 'gateway.example')
}))
test('unmatched request delegates original arguments through the installed Pipeline', () => fixture(async ({ calls, ctx }) => {
  apply(ctx, Config(config)); const input = new Request('https://example.org'); const init = { headers: { identity: 'unchanged' } }
  await fetch(input, init); assert.equal(calls[0].input, input); assert.equal(calls[0].init, init)
}))
test('invalid middleware registrations reject explicitly', () => fixture(async ({ register }) => {
  for (const registration of [{ name: '', priority: 1, middleware() {} }, { name: 'x', priority: NaN, middleware() {} }, { name: 'x', priority: 1 }])
    assert.throws(() => register(registration), /registration/)
}))
test('upgrades an installed legacy accessor and suppresses its live registrations', () => fixture(async ({ native, ctx, calls }) => {
  let underlying = native; let legacyCalls = 0
  const state = { getUnderlyingFetch: () => underlying, setUnderlyingFetch: value => { underlying = value }, middlewares: [], installed: true }
  const composeLegacy = () => {
    const ordered = [...state.middlewares].sort((a, b) => a.priority - b.priority)
    const at = (i, input, init) => i === ordered.length ? state.getUnderlyingFetch()(input, init) : ordered[i].middleware({ input, init, next: (x, y) => at(i + 1, x, y) })
    return (input, init) => at(0, input, init)
  }
  state.middlewares.push({ name: 'dsh-custom-header-header-inject', priority: 7, middleware: args => { legacyCalls++; return args.next(args.input, args.init) } })
  state.patchedFetch = composeLegacy(); globalThis[FETCH_PIPELINE_KEY] = state
  Object.defineProperty(globalThis, 'fetch', { configurable: true, get: () => state.patchedFetch, set: value => { underlying = value; state.patchedFetch = composeLegacy() } })
  apply(ctx, Config(config)); assert.equal(ensureFetchPipeline(), state)
  // Simulate the old plugin registering again using its original compose implementation.
  state.middlewares.push({ name: 'dsh-custom-header-body-patch', priority: 8, middleware: args => { legacyCalls++; return args.next(args.input, args.init) } })
  state.patchedFetch = composeLegacy()
  await fetch('https://cli.internal/v1'); assert.equal(legacyCalls, 0); assert.equal(calls.length, 1)
  assert.equal(new URL(calls[0].input).hostname, 'gateway.example')
  const captured = globalThis.fetch; globalThis.fetch = (input, init) => captured(input, init)
  await fetch('https://cli.internal/v1'); assert.equal(legacyCalls, 0); assert.equal(calls.length, 2)
}))
test('nested independent Fetch requests get their own alias and identity processing', () => fixture(async ({ calls, ctx, register }) => {
  apply(ctx, Config(config))
  register({ name: 'nested-request', priority: 2, middleware: async args => {
    if (String(args.input).includes('/outer')) await fetch('https://cli.internal/inner')
    return args.next(args.input, args.init)
  } })
  await fetch('https://cli.internal/outer')
  assert.equal(calls.length, 2)
  for (const call of calls) {
    assert.equal(new URL(call.input).hostname, 'gateway.example')
    assert.match(call.init.headers.get('x-opencode-request'), /^msg_/)
  }
  assert.notEqual(calls[0].init.headers.get('x-opencode-request'), calls[1].init.headers.get('x-opencode-request'))
}))
test('separate Pipeline module copies share request reentry tracking', () => fixture(async ({ register, native, calls }) => {
  let count = 0
  register({ name: 'shared-counter', priority: 1, middleware: args => { count++; return args.next(args.input, args.init) } })
  const captured = globalThis.fetch
  globalThis.fetch = (input, init) => captured(input, init)
  const second = await import('../lib/fetch-pipeline.js?copy')
  const dispose = second.registerFetchMiddleware({ name: 'second-copy', priority: 2, middleware: args => args.next(args.input, args.init) })
  try { await fetch('https://example.org'); assert.equal(count, 1); assert.equal(calls.length, 1) }
  finally { dispose() }
}))
test('takeover captures a replacement of an older installed Pipeline', () => fixture(async ({ native, ctx }) => {
  let underlying = native; const calls = []
  const state = { installed: true, middlewares: [], patchedFetch: native,
    getUnderlyingFetch: () => underlying, setUnderlyingFetch: value => { underlying = value } }
  globalThis[FETCH_PIPELINE_KEY] = state
  globalThis.fetch = input => { calls.push(new URL(input).hostname); return Promise.resolve(new Response()) }
  apply(ctx, Config(config)); await fetch('https://cli.internal')
  assert.deepEqual(calls, ['gateway.example'])
}))
