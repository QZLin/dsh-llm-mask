import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'
import React from 'react'
import Renderer, { act } from 'react-test-renderer'
import yaml from 'js-yaml'

function bundle() {
  let result
  vm.runInNewContext(fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), {
    URL,
    window: { __ModuleLoader__: { load(module) {
      assert.equal(module.id, 'dsh-llm-mask')
      result = module.factory(name => name === 'react' ? React : { SettingsForm: props => React.createElement('form', props, props.children) })
    } } },
  })
  return result
}
test('client mounts all existing settings slots using the shared config form', () => {
  const client = bundle(); const registrations = []; const form = {}
  client.apply({ effect(fn) { fn() }, configForms: { get(ns) { assert.equal(ns, 'llm-mask'); return form },
    whileServed(names, fn) { assert.equal(names[0], 'llm-mask'); return fn() } },
    slots: { inject(_, fn) { fn() }, register(options, component) { registrations.push({ options, component }) } } })
  assert.equal(registrations.length, 3)
  assert.equal(registrations[0].options.key, 'dsh-llm-mask')
  assert.equal(registrations[1].options.key, 'dsh-llm-mask#llm-mask')
  for (const registration of registrations) assert.equal(registration.options.inject().maskForm, form)
})
test('UI adds Gateway, Profile and User-Agent and saves atomic normal mutations', async () => {
  const { MaskPage } = bundle(); const mutations = []
  const form = { subscribe() { return () => {} }, getSnapshot() { return snapshot },
    async mutate(ops, revision) { mutations.push({ ops, revision }); return true } }
  const snapshot = { status: 'ready', value: { gateways: {}, profiles: {} }, writable: true, revision: 7 }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: form })) })
  const button = text => render.root.findAllByType('button').find(b => b.children.join('') === text)
  const edit = (label, value) => act(() => render.root.findByProps({ 'aria-label': label }).props.onChange({ target: { value } }))
  act(() => button('Add Profile').props.onClick()); edit('Profile name', 'codex')
  act(() => button('Add header').props.onClick()); edit('Header value', 'codex_cli_rs/0.x')
  act(() => button('Add Gateway').props.onClick()); edit('Gateway name', 'codex'); edit('Gateway origin', 'https://gateway.example.com')
  edit('Client Profile', 'codex'); edit('Remove headers', 'x-remove\nX-Other')
  await act(async () => render.root.findByType('form').props.onSave())
  const saved = JSON.parse(JSON.stringify(mutations[0]))
  assert.equal(saved.revision, 7)
  assert.deepEqual(saved.ops[0], { op: 'set', path: ['gateways'], value: { codex: { origin: 'https://gateway.example.com', profile: 'codex' } } })
  assert.deepEqual(saved.ops[1].value.codex, { headers: { 'user-agent': 'codex_cli_rs/0.x' }, removeHeaders: ['x-remove', 'X-Other'] })
  assert.equal(render.root.findByType('form').props.state.dirty, false)
  act(() => render.unmount())
})
test('read-only UI disables configuration controls', () => {
  const { MaskPage } = bundle(); const snapshot = { status: 'ready', value: {}, writable: false }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: {
    subscribe() { return () => {} }, getSnapshot() { return snapshot },
  } })) })
  assert.equal(render.root.findByType('form').props.state.writable, false)
  assert.ok(render.root.findAllByType('button').every(b => b.props.disabled))
  act(() => render.unmount())
})
test('bundle patch registers only llm-mask and package identity agrees', () => {
  const patch = yaml.load(fs.readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8'))
  assert.equal(patch.length, 1); assert.equal(patch[0].insert[0].id, 'llm-mask'); assert.equal(patch[0].insert[0].name, 'dsh-llm-mask')
  assert.equal(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).name, 'dsh-llm-mask')
})
test('invalid UI Gateway is retained and never submitted', async () => {
  const { MaskPage } = bundle(); let submitted = false
  const snapshot = { status: 'ready', value: { gateways: {}, profiles: {} }, writable: true, revision: 1 }
  const form = { subscribe() { return () => {} }, getSnapshot() { return snapshot }, async mutate() { submitted = true } }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: form })) })
  act(() => render.root.findAllByType('button').find(b => b.children[0] === 'Add Gateway').props.onClick())
  act(() => render.root.findByProps({ 'aria-label': 'Gateway name' }).props.onChange({ target: { value: 'foo.bar' } }))
  await act(async () => render.root.findByType('form').props.onSave())
  assert.equal(submitted, false); assert.equal(render.root.findByType('form').props.state.dirty, true)
  assert.equal(render.root.findByType('form').props.state.failed, true)
  act(() => render.unmount())
})
test('YAML settings have the same Gateway and Profile semantics', async () => {
  const { Config, fenceFetch } = await import('../lib/index.js')
  const document = yaml.load('gateways:\n  codex:\n    origin: https://example.com\n    profile: cli\nprofiles:\n  cli:\n    headers:\n      User-Agent: cli/1\n    removeHeaders: [x-remove]\n')
  const config = Config(document); let seen
  const wrapped = fenceFetch((url, init) => { seen = { url, init }; return Promise.resolve(new Response()) }, () => config)
  await wrapped('https://codex.internal/v1', { headers: { 'user-agent': 'harness', 'x-remove': 'remove' } })
  assert.equal(seen.url.href, 'https://example.com/v1'); assert.equal(seen.init.headers.get('user-agent'), 'cli/1')
  assert.equal(seen.init.headers.has('x-remove'), false)
  assert.throws(() => yaml.load('gateways:\n  codex: {}\n  codex: {}\n'), /duplicated mapping key/)
})
