import React from 'react'
import { SettingsForm } from '@deepseek-ai/dsh-client-ui-primitives'
import { validateConfig } from '../lib/config.js'
import { profileFields, advancedFields, headerRows, rewriteRows } from './fields.js'
import { en, zh, localeKey, localeDictionary } from './locales.js'
import { mountStyles } from './styles.js'
    const h = React.createElement;
    const SETTINGS_NS = 'llm-mask';
    const NS = 'settings.llm-mask';
    const inject = ['slots', 'locale', 'configForms'];
    function MaskPage({ maskForm, view, t = key => key }) {
      const state = React.useSyncExternalStore(
        React.useCallback(listener => maskForm.subscribe(listener), [maskForm]),
        () => maskForm.getSnapshot(),
      );
      const [draft, setDraft] = React.useState(null);
      const [saving, setSaving] = React.useState(false);
      const [error, setError] = React.useState('');
      if (view === 'summary') return t('Virtual Gateway routing and HTTP Client Profiles.');
      if (state.status === 'loading') return t('Loading settings…');
      if (state.status === 'unavailable') return t('Plugin is unavailable.');
      const value = draft ?? {
        gateways: Object.entries(state.value?.gateways ?? {}).map(([name, row]) => ({ name, ...row })),
        profiles: Object.entries(state.value?.profiles ?? {}).map(([name, row]) => ({
          ...row, name, extraHeaders: Object.entries(row.extraHeaders ?? {}).map(([key, value]) => ({ key, value })),
          urlRewrites: Object.entries(row.urlRewrites ?? {}).map(([pattern, target]) => ({ pattern, ...(typeof target === 'string' ? { path: target } : target) })),
          headers: Object.entries(row.headers ?? {}).map(([key, value]) => ({ key, value })),
          removeHeaders: (row.removeHeaders ?? []).join('\n'),
        })),
      };
      const disabled = state.writable === false || saving;
      const stage = next => { setDraft(next); setError(''); };
      const update = (section, index, patch) => stage({ ...value,
        [section]: value[section].map((row, i) => i === index ? { ...row, ...patch } : row),
      });
      const remove = (section, index) => stage({ ...value, [section]: value[section].filter((_, i) => i !== index) });
      const add = (section, row) => stage({ ...value, [section]: [...value[section], row] });
      const input = (label, val, onChange) => h('label', {}, t(label), h('input', {
        'aria-label': label, value: val ?? '', disabled, onChange: e => onChange(e.target.value),
      }));
      const save = async () => {
        if (!draft || disabled) return;
        setSaving(true);
        try {
          const unique = (rows, insensitive) => {
            const seen = new Set();
            for (const row of rows) {
              const key = insensitive ? row.name.toLowerCase() : row.name;
              if (!key.trim() || seen.has(key)) throw Error('Names must be nonempty and unique.');
              seen.add(key);
            }
          };
          unique(value.gateways, true); unique(value.profiles, false);
          const gateways = Object.fromEntries(value.gateways.map(({ name, profile, ...row }) =>
            [name, { ...row, ...(profile ? { profile } : {}) }]));
          const profiles = Object.fromEntries(value.profiles.map(row => {
            const seen = new Set();
            for (const header of row.headers) {
              if (seen.has(header.key.toLowerCase())) throw Error('Header names must be unique.');
              seen.add(header.key.toLowerCase());
            }
            const { name, headers, removeHeaders, extraHeaders, urlRewrites, ...options } = row;
            return [row.name, { ...Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)),
              ...(extraHeaders?.length ? { extraHeaders: headerRows(extraHeaders) } : {}),
              ...(urlRewrites?.length ? { urlRewrites: rewriteRows(urlRewrites) } : {}),
              headers: Object.fromEntries(row.headers.map(x => [x.key, x.value])),
              removeHeaders: row.removeHeaders.split('\n').map(x => x.trim()).filter(Boolean) }];
          }));
          validateConfig({ gateways, profiles });
          const accepted = await maskForm.mutate([
            { op: 'set', path: ['gateways'], value: gateways },
            { op: 'set', path: ['profiles'], value: profiles },
          ], state.revision);
          if (accepted) setDraft(null);
          else setError('Settings were rejected. Check aliases, origins and profiles.');
        } catch (error) { setError(error.message); }
        finally { setSaving(false); }
      };
      return h('div', { className: 'llmMask-root' }, h(SettingsForm, {
        labels: { unavailable: t('Plugin is unavailable.'), readOnly: t('Settings are read-only.'),
          saveFailed: t('Settings were rejected.'), save: t('Save'), saving: t('Saving…') },
        state: { available: true, writable: !disabled, dirty: draft !== null, invalid: false,
          saving, failed: Boolean(error) }, onSave: save,
        onDiscard: () => { setDraft(null); setError(''); },
      },
      h('h3', {}, t('Gateways')),
      ...value.gateways.map((row, i) => h('fieldset', { key: i, disabled },
        input('Gateway name', row.name, name => update('gateways', i, { name })),
        h('p', {}, `${row.name || 'name'}.internal`),
        input('Gateway origin', row.origin, origin => update('gateways', i, { origin })),
        h('label', {}, t('Client Profile'), h('select', { 'aria-label': 'Client Profile', value: row.profile ?? '',
          onChange: e => update('gateways', i, { profile: e.target.value }) },
          h('option', { value: '' }, t('None')),
          ...value.profiles.map(p => h('option', { key: p.name, value: p.name }, p.name)))),
        h('label', {}, h('input', { 'aria-label': 'Gateway requiredArray', type: 'checkbox', checked: row.compatibility?.requiredArray === true,
          onChange: e => update('gateways', i, { compatibility: { requiredArray: e.target.checked } }) }),
          t('Fill missing tool required arrays (JSON string bodies only)')),
        h('button', { type: 'button', onClick: () => remove('gateways', i) }, t('Remove Gateway')))),
      h('button', { type: 'button', disabled, onClick: () => add('gateways', { name: '', origin: '', profile: '' }) }, t('Add Gateway')),
      h('h3', {}, t('Client Profiles')),
      h('p', {}, t('Application headers only. Keep credentials in your existing provider.')),
      ...value.profiles.map((row, i) => h('fieldset', { key: i, disabled },
        input('Profile name', row.name, name => update('profiles', i, { name })),
        ...profileFields(row, i, update, disabled, t),
        h('details', {}, h('summary', {}, t('Advanced compatibility')),
        ...row.headers.map((header, j) => h('div', { key: j },
          input('Header name', header.key, key => update('profiles', i, {
            headers: row.headers.map((x, k) => k === j ? { ...x, key } : x) })),
          input('Header value', header.value, val => update('profiles', i, {
            headers: row.headers.map((x, k) => k === j ? { ...x, value: val } : x) })),
          h('button', { type: 'button', onClick: () => update('profiles', i, {
            headers: row.headers.filter((_, k) => k !== j) }) }, t('Remove header')))),
        h('button', { type: 'button', onClick: () => update('profiles', i, {
          headers: [...row.headers, { key: 'user-agent', value: '' }] }) }, t('Add header')),
        h('label', {}, t('Remove headers (one per line)'), h('textarea', {
          'aria-label': 'Remove headers', value: row.removeHeaders,
          onChange: e => update('profiles', i, { removeHeaders: e.target.value }) })),
        ...advancedFields(row, i, update, disabled, t)),
        h('button', { type: 'button', onClick: () => remove('profiles', i) }, t('Remove Profile')))),
      h('button', { type: 'button', disabled, onClick: () => add('profiles', { name: '', headers: [], removeHeaders: '' }) }, t('Add Profile')),
      error && h('p', { role: 'alert' }, error)));
    }
    function MaskPanel(props) {
      return h('section', { className: 'llmMask-panel' },
        h('h1', {}, props.t?.('LLM Mask') ?? 'LLM Mask'), h(MaskPage, props));
    }
    function MaskIcon({ size = 20 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, 'aria-hidden': true },
        h('path', { d: 'M4 6h16M4 12h16M4 18h16' }),
        h('circle', { cx: 9, cy: 6, r: 2, fill: 'var(--dsw-alias-bg-layer-1)' }),
        h('circle', { cx: 15, cy: 12, r: 2, fill: 'var(--dsw-alias-bg-layer-1)' }),
        h('circle', { cx: 7, cy: 18, r: 2, fill: 'var(--dsw-alias-bg-layer-1)' }));
    }
    function apply(ctx) {
      const form = ctx.configForms.get(SETTINGS_NS);
      const bound = ctx.locale?.bind?.(NS);
      const t = bound ? key => bound(localeKey(key)) : key => key;
      if (ctx.locale?.register) ctx.effect(() => ctx.locale.register(NS, { en: localeDictionary(en), zh: localeDictionary(zh) }), 'llm-mask: dictionaries');
      ctx.effect(mountStyles, 'llm-mask: responsive settings styles');
      const register = (slot, options, component = MaskPage) => ctx.slots.inject(slot, () =>
        ctx.slots.register({ ...options, name: slot, locale: NS,
          inject: () => ({ maskForm: form, t }) }, component));
      // Own navigation entries must remain visible even when the Host cannot
      // serve the namespace. The page then shows its unavailable state.
      ctx.effect(() => register('main', { key: SETTINGS_NS }, MaskPanel), 'llm-mask: main settings panel');
      ctx.effect(() => register('sidebar.panellist', {
        id: SETTINGS_NS, order: 35, label: () => t('LLM Mask'),
      }, MaskIcon), 'llm-mask: sidebar entry');
      ctx.effect(() => register('settings.section', {
        id: SETTINGS_NS, order: 50, label: () => t('LLM Mask'),
      }, MaskPanel), 'llm-mask: settings navigation');
      for (const [slot, key] of [
        ['plugins.bundle.config', 'dsh-llm-mask'],
        ['plugins.row.config', 'dsh-llm-mask#llm-mask'],
      ]) ctx.effect(() => ctx.configForms.whileServed([SETTINGS_NS], () =>
        register(slot, { key })), `llm-mask: ${slot}`);
    }

export { SETTINGS_NS, inject, apply, MaskPage, MaskPanel };
