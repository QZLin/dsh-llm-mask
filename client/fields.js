// Preset fields and scenario vocabulary adapted from dsh-custom-header (MIT).
// Copyright (c) 2026 Asaiuta. See THIRD_PARTY_NOTICES.md.
import React from 'react'
import { PROFILE_DEFAULTS } from '../lib/config.js'
import { PRESETS, scenarioOf } from './scenarios.js'
const h = React.createElement

export function headerRows(rows) {
  const seen = new Set()
  for (const row of rows) {
    if (seen.has(row.key.toLowerCase())) throw Error('Header names must be unique.')
    seen.add(row.key.toLowerCase())
  }
  return Object.fromEntries(rows.map(row => [row.key, row.value]))
}
export function rewriteRows(rows) {
  const seen = new Set()
  for (const row of rows) {
    if (seen.has(row.pattern)) throw Error('URL rewrite patterns must be unique.')
    seen.add(row.pattern)
  }
  return Object.fromEntries(rows.map(row => [row.pattern, {
    ...(row.path ? { path: row.path } : {}), ...(row.appendQuery ? { appendQuery: row.appendQuery } : {}),
  }]))
}

export function profileFields(row, index, update, disabled, t) {
  const edit = patch => update('profiles', index, patch)
  const optionLabel = (label, value) => ({ cli: t('CLI'), tui: t('TUI'), desktop: t('Desktop'), codex: t('Codex'), codex_claude_plugin: t('Claude Code Codex plugin') }[value] ?? value)
  const select = (label, value, values, onChange) => h('label', { key: label }, t(label), h('select', {
    'aria-label': label, value, disabled, onChange: e => onChange(e.target.value),
  }, ...values.map(value => h('option', { key: value, value }, value ? optionLabel(label, value) : t('Custom only')))))
  const text = (label, field) => h('label', { key: field }, t(label), h('input', {
    'aria-label': label, value: row[field] ?? PROFILE_DEFAULTS[field], disabled,
    onChange: e => edit({ [field]: e.target.value }),
  }))
  const result = [select('Identity preset', row.preset ?? '', ['', ...PRESETS], preset => {
    edit({ preset: preset || undefined })
  }), h('p', { key: 'scenario' }, t(scenarioOf(row.preset)))]
  if (row.preset === 'codex') {
    result.push(select('Codex client variant', row.codexVariant ?? 'cli', ['cli', 'tui', 'desktop'], codexVariant => edit({ codexVariant })))
    if (['cli', 'tui'].includes(row.codexVariant ?? 'cli')) result.push(text('Codex CLI version', 'codexCliVersion'))
    else result.push(text('Codex Desktop version', 'codexDesktopVersion'))
  }
  if (row.preset === 'auto') {
    result.push(select('Codex fallback', row.codexFallback ?? 'codex', ['codex', 'codex_claude_plugin'], codexFallback => edit({ codexFallback })))
    if ((row.codexFallback ?? 'codex') === 'codex') {
      result.push(select('Codex fallback variant', row.codexFallbackVariant ?? 'cli', ['cli', 'tui', 'desktop'], codexFallbackVariant => edit({ codexFallbackVariant })))
      if (['cli', 'tui'].includes(row.codexFallbackVariant ?? 'cli')) result.push(text('Codex CLI version', 'codexCliVersion'))
      else result.push(text('Codex Desktop version', 'codexDesktopVersion'))
    }
  }
  if (['auto', 'claude_code_messages'].includes(row.preset)) result.push(
    text('Claude CLI version', 'claudeCliVersion'), text('Anthropic beta headers', 'anthropicBeta'),
    select('Claude system block', row.claudeSystemBlock ?? 'identity', ['identity', 'billing'], claudeSystemBlock => edit({ claudeSystemBlock })))
  if (row.preset === 'opencode_zen') result.push(text('opencode version', 'opencodeVersion'),
    text('opencode client', 'opencodeClient'), text('opencode project', 'opencodeProject'),
    h('label', { key: 'free' }, h('input', { 'aria-label': 'opencode Zen free tier', type: 'checkbox', disabled,
      checked: row.opencodeZenFree ?? false, onChange: e => edit({ opencodeZenFree: e.target.checked }) }), t('opencode Zen free tier')))
  return result
}

export function advancedFields(row, index, update, disabled, t) {
  const edit = patch => update('profiles', index, patch)
  const text = (label, value, onChange) => h('label', {}, t(label), h('input', {
    'aria-label': label, value: value ?? '', disabled, onChange: e => onChange(e.target.value),
  }))
  const extra = row.extraHeaders ?? []
  const rewrites = row.urlRewrites ?? []
  return [h('h4', { key: 'extra' }, t('Additional header overrides')),
    ...extra.map((header, i) => h('div', { key: `extra-${i}`, className: 'llmMask-fields' },
      text('Additional header name', header.key, key => edit({ extraHeaders: extra.map((x, j) => i === j ? { ...x, key } : x) })),
      text('Additional header value', header.value, value => edit({ extraHeaders: extra.map((x, j) => i === j ? { ...x, value } : x) })),
      h('button', { type: 'button', disabled, onClick: () => edit({ extraHeaders: extra.filter((_, j) => i !== j) }) }, t('Remove additional header')))),
    h('button', { key: 'add-extra', type: 'button', disabled,
      onClick: () => edit({ extraHeaders: [...extra, { key: '', value: '' }] }) }, t('Add additional header')),
    h('h4', { key: 'url' }, t('URL rewrite rules')),
    ...rewrites.map((rule, i) => h('div', { key: `url-${i}`, className: 'llmMask-fields' },
      ...[['Path pattern', 'pattern'], ['Replacement path', 'path'], ['Append query', 'appendQuery']].map(([label, field]) =>
        text(label, rule[field], value => edit({ urlRewrites: rewrites.map((x, j) => i === j ? { ...x, [field]: value } : x) }))),
      h('button', { type: 'button', disabled, onClick: () => edit({ urlRewrites: rewrites.filter((_, j) => i !== j) }) }, t('Remove URL rule')))),
    h('button', { key: 'add-url', type: 'button', disabled,
      onClick: () => edit({ urlRewrites: [...rewrites, { pattern: '', path: '', appendQuery: '' }] }) }, t('Add URL rule'))]
}
