import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'
import React from 'react'
import Renderer, { act } from 'react-test-renderer'
import yaml from 'js-yaml'

function bundle(globals = {}) {
  let result
  vm.runInNewContext(fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'), {
    URL, Headers, ...globals,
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
  assert.equal(registrations.length, 5)
  const bySlot = name => registrations.find(row => row.options.name === name)
  assert.equal(bySlot('main').options.key, 'llm-mask')
  assert.equal(bySlot('sidebar.panellist').options.id, 'llm-mask')
  assert.equal(bySlot('settings.section').options.id, 'llm-mask')
  assert.equal(bySlot('plugins.bundle.config').options.key, 'dsh-llm-mask')
  assert.equal(bySlot('plugins.row.config').options.key, 'dsh-llm-mask#llm-mask')
  assert.equal(bySlot('plugins.item'), undefined)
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
test('UI saves preset options, additional overrides and URL rules using the current revision', async () => {
  const { MaskPage } = bundle(); const mutations = []
  const snapshot = { status: 'ready', value: { gateways: { cli: { origin: 'https://gateway.example', profile: 'cli' } }, profiles: { cli: {} } }, writable: true, revision: 11 }
  const form = { subscribe() { return () => {} }, getSnapshot() { return snapshot }, async mutate(ops, revision) { mutations.push({ ops, revision }); return true } }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: form })) })
  const edit = (label, value) => act(() => render.root.findByProps({ 'aria-label': label }).props.onChange({ target: { value } }))
  const click = text => act(() => render.root.findAllByType('button').find(b => b.children[0] === text).props.onClick())
  edit('Identity preset', 'claude_code_messages'); edit('Claude CLI version', '2.9.0'); edit('Claude system block', 'billing')
  click('Add additional header'); edit('Additional header name', 'originator'); edit('Additional header value', 'custom')
  click('Add URL rule'); edit('Path pattern', '/old'); edit('Replacement path', '/v1/messages'); edit('Append query', 'beta=true')
  await act(async () => render.root.findByType('form').props.onSave())
  const saved = JSON.parse(JSON.stringify(mutations[0])); assert.equal(saved.revision, 11)
  const profile = saved.ops[1].value.cli; assert.equal(profile.preset, 'claude_code_messages'); assert.equal(profile.claudeCliVersion, '2.9.0')
  assert.equal(profile.claudeSystemBlock, 'billing'); assert.deepEqual(profile.extraHeaders, { originator: 'custom' })
  assert.deepEqual(profile.urlRewrites, { '/old': { path: '/v1/messages', appendQuery: 'beta=true' } })
  act(() => render.unmount())
})
test('removing a referenced Profile rejects the save and retains the draft', async () => {
  const { MaskPage } = bundle(); let writes = 0
  const snapshot = { status: 'ready', value: { gateways: { cli: { origin: 'https://gateway.example', profile: 'cli' } }, profiles: { cli: {} } }, writable: true, revision: 1 }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: { subscribe() { return () => {} }, getSnapshot() { return snapshot }, async mutate() { writes++ } } })) })
  act(() => render.root.findAllByType('button').find(b => b.children[0] === 'Remove Profile').props.onClick())
  await act(async () => render.root.findByType('form').props.onSave())
  assert.equal(writes, 0); assert.equal(render.root.findByType('form').props.state.dirty, true)
  assert.equal(render.root.findByType('form').props.state.failed, true); act(() => render.unmount())
})
test('server rejection retains profile edits and Gateway removal is saved', async () => {
  const { MaskPage } = bundle(); let accepted = false; const writes = []
  const snapshot = { status: 'ready', value: { gateways: { cli: { origin: 'https://gateway.example' } }, profiles: { cli: {} } }, writable: true, revision: 3 }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: { subscribe() { return () => {} }, getSnapshot() { return snapshot }, async mutate(ops, revision) { writes.push({ ops, revision }); return accepted } } })) })
  act(() => render.root.findByProps({ 'aria-label': 'Identity preset' }).props.onChange({ target: { value: 'opencode_zen' } }))
  await act(async () => render.root.findByType('form').props.onSave())
  assert.equal(render.root.findByType('form').props.state.dirty, true)
  assert.equal(render.root.findByProps({ 'aria-label': 'Identity preset' }).props.value, 'opencode_zen')
  accepted = true
  act(() => render.root.findAllByType('button').find(b => b.children[0] === 'Remove Gateway').props.onClick())
  await act(async () => render.root.findByType('form').props.onSave())
  assert.deepEqual(JSON.parse(JSON.stringify(writes.at(-1).ops[0].value)), {})
  act(() => render.unmount())
})
test('default configuration is empty and safe', async () => {
  const { Config, validateConfig } = await import('../lib/index.js')
  assert.equal(validateConfig(Config({})).size, 0)
})
test('English and Chinese locale dictionaries bind the same settings form', () => {
  const client = bundle(); let dictionaries; const registrations = []
  const context = { effect(fn) { fn() }, locale: {
    register(ns, value) { assert.equal(ns, 'settings.llm-mask'); dictionaries = value; return () => {} },
    bind() { return key => dictionaries.zh[key] },
  }, configForms: { get() { return {} }, whileServed(_, fn) { return fn() } },
    slots: { inject(_, fn) { fn() }, register(options) { registrations.push(options) } } }
  client.apply(context)
  assert.deepEqual(Object.keys(dictionaries.zh).sort(), Object.keys(dictionaries.en).sort())
  assert.equal(dictionaries.en.gateways, 'Gateways'); assert.notEqual(dictionaries.zh.gateways, 'Gateways')
  assert.equal(registrations[0].inject().t('Gateways'), dictionaries.zh.gateways)
})
test('per-Gateway compatibility checkbox is persisted through normal mutation', async () => {
  const { MaskPage } = bundle(); let saved
  const snapshot = { status: 'ready', value: { gateways: { cli: { origin: 'https://gateway.example', profile: 'cli' } }, profiles: { cli: {} } }, writable: true, revision: 1 }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: {
    subscribe() { return () => {} }, getSnapshot() { return snapshot }, async mutate(ops) { saved = ops; return true },
  } })) })
  act(() => render.root.findByProps({ 'aria-label': 'Gateway requiredArray' }).props.onChange({ target: { checked: true } }))
  await act(async () => render.root.findByType('form').props.onSave())
  assert.equal(saved[0].value.cli.compatibility.requiredArray, true); act(() => render.unmount())
})
test('settings schema survives the Host-to-browser wire without module closures', async () => {
  const { default: Schema } = await import('@deepseek-ai/schemastery')
  const { Config, validateConfig } = await import('../lib/index.js')
  const wire = JSON.parse(JSON.stringify(Config.toJSON()))
  // Harness volatileForm removes reference metadata before rehydrating the
  // serialized schema in ConfigFormController.decode().
  for (const node of Object.values(wire.refs)) delete node.meta?.volatile
  assert.doesNotMatch(JSON.stringify(wire), /"callback"|validateConfig|normalizeProfile/)
  const clientSchema = new Schema(wire)
  for (const value of [{ gateways: {}, profiles: {} }, {
    gateways: { cli: { origin: 'https://gateway.example.com', profile: 'cli' } },
    profiles: { cli: { preset: 'claude_code_messages', headers: { 'user-agent': 'custom' },
      urlRewrites: { '/old': { path: '/v1/messages', appendQuery: 'beta=true' } } } },
  }]) {
    const decoded = clientSchema(value)
    assert.equal(validateConfig(decoded).size, Object.keys(value.gateways).length)
  }
  assert.throws(() => clientSchema({ profiles: { cli: { headers: { Host: 'bad' } } } }), /headers/)
})
test('sidebar entry is available before settings are served and owns its main panel', () => {
  const client = bundle(); const rows = []; let watches = 0
  const unavailable = { status: 'unavailable' }
  const form = { getSnapshot() { return unavailable }, subscribe() { return () => {} } }
  client.apply({ effect(fn) { fn() }, configForms: { get() { return form },
    whileServed() { watches++; return () => {} } },
    slots: { inject(_, fn) { return fn() }, register(options, component) { rows.push({ options, component }); return () => {} } } })
  assert.equal(watches, 2)
  assert.deepEqual(rows.map(row => row.options.name), ['main', 'sidebar.panellist', 'settings.section'])
  const main = rows[0]; assert.equal(main.options.key, rows[1].options.id)
  let render; act(() => { render = Renderer.create(React.createElement(main.component, main.options.inject())) })
  assert.equal(render.root.findByType('h1').children[0], 'LLM Mask')
  assert.match(JSON.stringify(render.toJSON()), /Plugin is unavailable/)
  act(() => render.unmount())
})
test('sidebar form moves from loading to editable after wire-schema decoding and saves the revision', async () => {
  const { Config } = await import('../lib/index.js')
  const { default: Schema } = await import('@deepseek-ai/schemastery')
  const wire = JSON.parse(JSON.stringify(Config.toJSON()))
  for (const node of Object.values(wire.refs)) delete node.meta?.volatile
  const decoder = new Schema(wire)
  let snapshot = { status: 'loading', writable: false }; const listeners = new Set(); const writes = []
  const form = { getSnapshot: () => snapshot, subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    async mutate(ops, revision) { writes.push({ ops, revision }); return true } }
  const client = bundle(); const rows = []
  client.apply({ effect(fn) { fn() }, configForms: { get() { return form }, whileServed() { return () => {} } },
    slots: { inject(_, fn) { return fn() }, register(options, component) { rows.push({ options, component }); return () => {} } } })
  const main = rows.find(row => row.options.name === 'main'); let render
  act(() => { render = Renderer.create(React.createElement(main.component, main.options.inject())) })
  assert.match(JSON.stringify(render.toJSON()), /Loading settings/)
  await act(async () => {
    snapshot = { status: 'ready', writable: true, revision: 23, value: decoder({ gateways: {}, profiles: {} }) }
    for (const listener of listeners) listener()
  })
  assert.doesNotMatch(JSON.stringify(render.toJSON()), /Loading settings/)
  act(() => render.root.findAllByType('button').find(button => button.children[0] === 'Add Gateway').props.onClick())
  act(() => render.root.findByProps({ 'aria-label': 'Gateway name' }).props.onChange({ target: { value: 'cli' } }))
  act(() => render.root.findByProps({ 'aria-label': 'Gateway origin' }).props.onChange({ target: { value: 'https://gateway.example.com' } }))
  await act(async () => render.root.findByType('form').props.onSave())
  assert.equal(writes[0].revision, 23)
  assert.equal(writes[0].ops[0].value.cli.origin, 'https://gateway.example.com')
  act(() => render.unmount()); assert.equal(listeners.size, 0)
})
test('Gateway table and Mask list retain separate rows and disable populated read-only editors', () => {
  const { MaskPage } = bundle()
  const snapshot = { status: 'ready', writable: false, value: {
    gateways: { codex: { origin: 'https://gateway.example', profile: 'cli' }, plain: { origin: 'https://plain.example' } },
    profiles: { cli: { preset: 'claude_code_messages', headers: { 'user-agent': 'custom' }, removeHeaders: ['x-remove'],
      extraHeaders: { originator: 'cli' }, urlRewrites: { '/old': '/v1/messages' } } },
  } }
  let render
  act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: {
    subscribe() { return () => {} }, getSnapshot() { return snapshot },
  } })) })
  const gateways = render.root.findByProps({ className: 'llmMask-gateways' })
  const masks = render.root.findByProps({ className: 'llmMask-masks' })
  assert.equal(gateways.findByType('tbody').findAllByType('tr').length, 2)
  assert.equal(gateways.findAllByType('th').length, 5)
  assert.equal(masks.findByType('ul').findAllByType('li').length, 1)
  assert.equal(masks.findByProps({ className: 'llmMask-rule-counts' }).findAllByType('span')[0].children[0], '2 Header rules')
  for (const type of ['input', 'select', 'textarea', 'button'])
    assert.ok(render.root.findAllByType(type).every(control => control.props.disabled === true), type)
  assert.equal(gateways.props['aria-labelledby'], gateways.findByType('h2').props.id)
  assert.equal(masks.props['aria-labelledby'], masks.findByType('h2').props.id)
  act(() => render.unmount())
})
test('adding the reported hostname/path previews correct addresses and saves only the origin', async () => {
  const { MaskPage } = bundle(); let saved
  const snapshot = { status: 'ready', writable: true, revision: 31, value: { gateways: {}, profiles: {} } }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: {
    subscribe() { return () => {} }, getSnapshot() { return snapshot }, async mutate(ops, revision) { saved = { ops, revision }; return true },
  } })) })
  act(() => render.root.findAllByType('button').find(button => button.children[0] === 'Add Gateway').props.onClick())
  act(() => render.root.findByProps({ 'aria-label': 'Gateway name' }).props.onChange({ target: { value: 'agentrouter' } }))
  act(() => render.root.findByProps({ 'aria-label': 'Gateway origin' }).props.onChange({ target: { value: 'ps.air-outer.com/v1' } }))
  const preview = JSON.stringify(render.toJSON())
  assert.match(preview, /https:\/\/ps\.air-outer\.com/)
  assert.match(preview, /https:\/\/agentrouter\.internal\/v1/)
  assert.equal(render.root.findByProps({ 'aria-label': 'Gateway origin' }).props['aria-invalid'], false)
  await act(async () => render.root.findByType('form').props.onSave())
  assert.equal(saved.revision, 31)
  assert.equal(saved.ops[0].value.agentrouter.origin, 'https://ps.air-outer.com')
  assert.equal(render.root.findByType('form').props.state.failed, false)
  assert.match(JSON.stringify(render.toJSON()), /https:\/\/agentrouter\.internal\/v1/)
  act(() => render.unmount())
})
test('unsafe API address remains a draft and never reaches configuration mutation', async () => {
  const { MaskPage } = bundle(); let writes = 0
  const snapshot = { status: 'ready', writable: true, revision: 1, value: { gateways: { cli: { origin: 'https://gateway.example.com' } }, profiles: {} } }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: {
    subscribe() { return () => {} }, getSnapshot() { return snapshot }, async mutate() { writes++; return true },
  } })) })
  act(() => render.root.findByProps({ 'aria-label': 'Gateway origin' }).props.onChange({ target: { value: 'example.com/v1?token=private' } }))
  assert.equal(render.root.findByProps({ 'aria-label': 'Gateway origin' }).props['aria-invalid'], true)
  await act(async () => render.root.findByType('form').props.onSave())
  assert.equal(writes, 0); assert.equal(render.root.findByType('form').props.state.dirty, true)
  act(() => render.unmount())
})
test('the complete reported HTTPS origin saves successfully even with pasted trailing whitespace', async () => {
  const { MaskPage } = bundle()
  for (const origin of ['https://ps.air-outer.com', 'https://ps.air-outer.com ']) {
    let saved
    const snapshot = { status: 'ready', writable: true, revision: 1, value: { gateways: { agentrouter: { origin: 'https://old.example.com' } }, profiles: {} } }
    let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { maskForm: {
      subscribe() { return () => {} }, getSnapshot() { return snapshot }, async mutate(ops) { saved = ops; return true },
    } })) })
    act(() => render.root.findByProps({ 'aria-label': 'Gateway origin' }).props.onChange({ target: { value: origin } }))
    await act(async () => render.root.findByType('form').props.onSave())
    assert.equal(saved[0].value.agentrouter.origin, 'https://ps.air-outer.com')
    assert.equal(render.root.findByType('form').props.state.failed, false)
    act(() => render.unmount())
  }
})
test('untranslated dynamic validation errors retain their readable reason', async () => {
  const { MaskPage } = bundle()
  const snapshot = { status: 'ready', writable: true, revision: 1, value: { gateways: { agentrouter: { origin: 'https://ps.air-outer.com', profile: 'missing' } }, profiles: {} } }
  let render; act(() => { render = Renderer.create(React.createElement(MaskPage, { t: () => 'untranslated_key', maskForm: {
    subscribe() { return () => {} }, getSnapshot() { return snapshot }, async mutate() { throw Error('Must not mutate invalid settings') },
  } })) })
  act(() => render.root.findByProps({ 'aria-label': 'Gateway origin' }).props.onChange({ target: { value: 'https://ps.air-outer.com' } }))
  await act(async () => render.root.findByType('form').props.onSave())
  assert.match(render.root.findByProps({ role: 'alert' }).children[0], /unknown Client Profile: missing/)
  act(() => render.unmount())
})
test('settings panel keeps the sidebar desktop layout without collapsing into stacked cards', () => {
  const mounted = []
  const rows = []
  const client = bundle({ document: {
    getElementById() { return null },
    createElement(tag) { return { tag, id: '', textContent: '', remove() {} } },
    head: { append(el) { mounted.push(el) } },
  } })
  const snapshot = { status: 'ready', writable: true, value: { gateways: {}, profiles: {} } }
  const form = { getSnapshot() { return snapshot }, subscribe() { return () => {} } }
  client.apply({
    effect(fn) { fn() },
    configForms: { get() { return form }, whileServed(_, fn) { return fn() } },
    slots: { inject(_, fn) { return fn() }, register(options, component) { rows.push({ options, component }); return () => {} } },
  })
  assert.equal(mounted.length, 1)
  const css = mounted[0].textContent
  assert.doesNotMatch(css, /@container\s+llm-mask\s*\(max-width:640px\)/)
  assert.match(css, /@container\s+llm-mask\s*\(max-width:900px\)/)
  assert.match(css, /@media\(max-width:640px\)/)
  assert.match(css, /\.llmMask-panel\.llmMask-panel-settings\{height:auto;overflow:visible;padding:0\}/)
  const main = rows.find(row => row.options.name === 'main')
  const settings = rows.find(row => row.options.name === 'settings.section')
  let mainRender, settingsRender
  act(() => {
    mainRender = Renderer.create(React.createElement(main.component, main.options.inject()))
    settingsRender = Renderer.create(React.createElement(settings.component, settings.options.inject()))
  })
  assert.equal(mainRender.root.findByType('section').props.className, 'llmMask-panel')
  assert.equal(settingsRender.root.findByType('section').props.className, 'llmMask-panel llmMask-panel-settings')
  assert.equal(mainRender.root.findByType('table').props.className, settingsRender.root.findByType('table').props.className)
  act(() => { mainRender.unmount(); settingsRender.unmount() })
})
