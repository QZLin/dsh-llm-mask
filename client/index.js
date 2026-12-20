import React from 'react'
import { SettingsForm } from '@deepseek-ai/dsh-client-ui-primitives'
import { validateConfig, migrateProfileIdentity } from '../lib/config.js'
import { profileFields, advancedFields, headerRows, rewriteRows } from './fields.js'
import { en, zh, localeKey, localeDictionary } from './locales.js'
import { mountStyles } from './styles.js'
import { resolveGatewayAddress } from './gateway-address.js'
    const h = React.createElement;
    const SETTINGS_NS = 'llm-mask';
    const NS = 'settings.llm-mask';
    const inject = ['slots', 'locale', 'configForms'];
    function MaskPage({ maskForm, view, t = key => key }) {
      const state = React.useSyncExternalStore(
        React.useCallback(listener => maskForm.subscribe(listener), [maskForm]),
        () => maskForm.getSnapshot(),
      );
      const sectionId = React.useId();
      const gatewaysTitle = `${sectionId}-gateways`;
      const masksTitle = `${sectionId}-masks`;
      const [draft, setDraft] = React.useState(null);
      const [saving, setSaving] = React.useState(false);
      const [error, setError] = React.useState('');
      const [providerHints, setProviderHints] = React.useState([]);
      if (view === 'summary') return t('Virtual Gateway routing and HTTP Client Profiles.');
      if (state.status === 'loading') return t('Loading settings…');
      if (state.status === 'unavailable') return t('Plugin is unavailable.');
      const value = draft ?? {
        gateways: Object.entries(state.value?.gateways ?? {}).map(([name, row]) => ({ name, ...row })),
        profiles: Object.entries(state.value?.profiles ?? {}).map(([name, raw]) => {
          const row = migrateProfileIdentity(raw)
          return {
            ...row, name, extraHeaders: Object.entries(row.extraHeaders ?? {}).map(([key, value]) => ({ key, value })),
            urlRewrites: Object.entries(row.urlRewrites ?? {}).map(([pattern, target]) => ({ pattern, ...(typeof target === 'string' ? { path: target } : target) })),
            headers: Object.entries(row.headers ?? {}).map(([key, value]) => ({ key, value })),
            removeHeaders: (row.removeHeaders ?? []).join('\n'),
          }
        }),
      };
      const disabled = state.writable === false || saving;
      const stage = next => { setDraft(next); setError(''); setProviderHints([]); };
      const update = (section, index, patch) => stage({ ...value,
        [section]: value[section].map((row, i) => i === index ? { ...row, ...patch } : row),
      });
      const remove = (section, index) => stage({ ...value, [section]: value[section].filter((_, i) => i !== index) });
      const add = (section, row) => stage({ ...value, [section]: [...value[section], row] });
      const input = (label, val, onChange) => h('label', {}, h('span', { className: 'llmMask-label' }, t(label)), h('input', {
        'aria-label': label, value: val ?? '', disabled, onChange: e => onChange(e.target.value),
      }));
      const errorText = message => Object.hasOwn(en, message) ? t(message) : message;
      const originField = (row, i) => {
        let address, failure;
        if (row.origin?.trim()) {
          try { address = resolveGatewayAddress(row.origin, row.name); }
          catch (error) { failure = errorText(error.message); }
        }
        return h('div', { className: 'llmMask-origin-editor' },
          h('label', {}, h('span', { className: 'llmMask-label' }, t('Gateway origin')),
            h('input', { 'aria-label': 'Gateway origin', value: row.origin ?? '', disabled,
              placeholder: 'https://gateway.example.com', 'aria-invalid': Boolean(failure),
              'aria-describedby': `${sectionId}-origin-${i}`,
              onChange: e => update('gateways', i, { origin: e.target.value }) })),
          h('div', { id: `${sectionId}-origin-${i}`, className: 'llmMask-origin-hint' },
            failure ? h('span', { role: 'status' }, failure) : !address
              ? t('Paste an origin or API base URL, e.g. ps.air-outer.com/v1.')
              : h(React.Fragment, {},
                address.origin !== row.origin ? h('div', {}, t('Gateway origin to save'), ': ', h('code', {}, address.origin)) : null,
                address.pathname !== '/' ? h('div', {}, t('Provider base URL'), ': ', h('code', {}, address.providerBaseURL)) : null)));
      };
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
          const hints = [];
          const gateways = Object.fromEntries(value.gateways.map(({ name, profile, ...row }) => {
            const address = resolveGatewayAddress(row.origin, name);
            if (address.pathname !== '/') hints.push(address.providerBaseURL);
            return [name, { ...row, origin: address.origin, ...(profile ? { profile } : {}) }];
          }));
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
          if (accepted) { setDraft(null); setProviderHints(hints); }
          else setError('Settings were rejected. Check aliases, origins and profiles.');
        } catch (error) { setError(errorText(error.message)); }
        finally { setSaving(false); }
      };
      return h('div', { className: 'llmMask-root' }, h(SettingsForm, {
        labels: { unavailable: t('Plugin is unavailable.'), readOnly: t('Settings are read-only.'),
          saveFailed: t('Settings were rejected.'), save: t('Save'), saving: t('Saving…') },
        state: { available: true, writable: !disabled, dirty: draft !== null, invalid: false,
          saving, failed: Boolean(error) }, onSave: save,
        onDiscard: () => { setDraft(null); setError(''); setProviderHints([]); },
      },
      h('section', { className: 'llmMask-gateways', 'aria-labelledby': gatewaysTitle },
        h('header', { className: 'llmMask-section-head' },
          h('div', {}, h('h2', { id: gatewaysTitle }, t('Gateways'),
            h('span', { className: 'llmMask-count' }, value.gateways.length)),
            h('p', {}, t('Route virtual hosts to Gateway origins.'))),
          h('button', { type: 'button', disabled, onClick: () => add('gateways', { name: '', origin: '', profile: '' }) }, t('Add Gateway'))),
        h('div', { className: 'llmMask-table-wrap' }, h('table', { className: 'llmMask-table', 'aria-label': t('Gateways') },
          h('thead', {}, h('tr', {}, ...['Gateway name', 'Gateway origin', 'Client Profile', 'Compatibility', 'Actions'].map(label =>
            h('th', { key: label, scope: 'col' }, t(label))))),
          h('tbody', {}, value.gateways.length === 0
            ? h('tr', {}, h('td', { colSpan: 5, className: 'llmMask-empty' }, t('No Gateways configured.')))
            : value.gateways.map((row, i) => h('tr', { key: i },
              h('td', { 'data-label': t('Gateway name') },
                input('Gateway name', row.name, name => update('gateways', i, { name })),
                h('code', { className: 'llmMask-virtual-host' }, `${row.name || 'name'}.internal`)),
              h('td', { 'data-label': t('Gateway origin') }, originField(row, i)),
              h('td', { 'data-label': t('Client Profile') }, h('label', {},
                h('span', { className: 'llmMask-label' }, t('Client Profile')),
                h('select', { 'aria-label': 'Client Profile', disabled, value: row.profile ?? '',
                  onChange: e => update('gateways', i, { profile: e.target.value }) },
                  h('option', { value: '' }, t('None')),
                  ...value.profiles.map((profile, index) => h('option', { key: index, value: profile.name }, profile.name))))),
              h('td', { 'data-label': t('Compatibility') }, h('label', { className: 'llmMask-check',
                title: t('Fill missing tool required arrays (JSON string bodies only)') },
                h('input', { 'aria-label': 'Gateway requiredArray', type: 'checkbox', disabled,
                  checked: row.compatibility?.requiredArray === true,
                  onChange: e => update('gateways', i, { compatibility: { requiredArray: e.target.checked } }) }), t('Tool schema'))),
              h('td', { 'data-label': t('Actions'), className: 'llmMask-actions' }, h('button', { type: 'button', disabled,
                className: 'llmMask-remove', onClick: () => remove('gateways', i) }, t('Remove Gateway'))))))))),
      h('section', { className: 'llmMask-masks', 'aria-labelledby': masksTitle },
        h('header', { className: 'llmMask-section-head' },
          h('div', {}, h('h2', { id: masksTitle }, t('Client Profiles'),
            h('span', { className: 'llmMask-count' }, value.profiles.length)),
            h('p', {}, t('Choose a client identity for each Gateway.'))),
          h('button', { type: 'button', disabled, onClick: () => add('profiles', { name: '', headers: [], removeHeaders: '' }) }, t('Add Profile'))),
        value.profiles.length === 0 ? h('p', { className: 'llmMask-empty' }, t('No Client Profiles configured.')) : null,
        h('ul', { className: 'llmMask-mask-list' }, ...value.profiles.map((row, i) => {
          const fields = profileFields(row, i, update, disabled, t);
          const removed = row.removeHeaders.split('\n').filter(key => key.trim()).length;
          return h('li', { key: i, className: 'llmMask-mask-item' },
            h('div', { className: 'llmMask-mask-head' },
              input('Profile name', row.name, name => update('profiles', i, { name })), fields[0],
              h('div', { className: 'llmMask-rule-counts' },
                h('span', {}, `${row.headers.length + (row.extraHeaders?.length ?? 0)} ${t('Header rules')}`),
                h('span', {}, `${removed} ${t('Removed headers')}`),
                h('span', {}, `${row.urlRewrites?.length ?? 0} ${t('URL rules')}`)),
              h('button', { type: 'button', disabled, className: 'llmMask-remove',
                onClick: () => remove('profiles', i) }, t('Remove Profile'))),
            h('details', { className: 'llmMask-profile-options' }, h('summary', {}, t('Profile options')),
              h('div', { className: 'llmMask-identity-fields' }, ...fields.slice(1)),
              h('h4', {}, t('Custom headers')),
              h('p', { className: 'llmMask-hint' }, t('Application headers only. Keep credentials in your existing provider.')),
              ...row.headers.map((header, j) => h('div', { key: j, className: 'llmMask-header-row' },
                input('Header name', header.key, key => update('profiles', i, {
                  headers: row.headers.map((x, k) => k === j ? { ...x, key } : x) })),
                input('Header value', header.value, val => update('profiles', i, {
                  headers: row.headers.map((x, k) => k === j ? { ...x, value: val } : x) })),
                h('button', { type: 'button', disabled, className: 'llmMask-remove', onClick: () => update('profiles', i, {
                  headers: row.headers.filter((_, k) => k !== j) }) }, t('Remove header')))),
              h('button', { type: 'button', disabled, onClick: () => update('profiles', i, {
                headers: [...row.headers, { key: 'user-agent', value: '' }] }) }, t('Add header')),
              h('label', { className: 'llmMask-removals' }, t('Remove headers (one per line)'), h('textarea', {
                'aria-label': 'Remove headers', disabled, rows: 3, value: row.removeHeaders,
                onChange: e => update('profiles', i, { removeHeaders: e.target.value }) })),
              h('details', { className: 'llmMask-advanced' }, h('summary', {}, t('Advanced compatibility')),
                ...advancedFields(row, i, update, disabled, t))));
        }))),
      providerHints.length > 0 && h('div', { className: 'llmMask-provider-hints', role: 'status' },
        h('p', {}, t('Set these base URLs in your existing Providers; API paths are not stored in Gateway origins.')),
        ...providerHints.map(url => h('code', { key: url }, url))),
      error && h('p', { role: 'alert' }, error)));
    }
    function MaskPanel({ surface, ...props }) {
      return h('section', { className: surface === 'settings' ? 'llmMask-panel llmMask-panel-settings' : 'llmMask-panel' },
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
      const register = (slot, options, component = MaskPage, extra = {}) => ctx.slots.inject(slot, () =>
        ctx.slots.register({ ...options, name: slot, locale: NS,
          inject: () => ({ maskForm: form, t, ...extra }) }, component));
      // Own navigation entries must remain visible even when the Host cannot
      // serve the namespace. The page then shows its unavailable state.
      ctx.effect(() => register('main', { key: SETTINGS_NS }, MaskPanel), 'llm-mask: main settings panel');
      ctx.effect(() => register('sidebar.panellist', {
        id: SETTINGS_NS, order: 35, label: () => t('LLM Mask'),
      }, MaskIcon), 'llm-mask: sidebar entry');
      ctx.effect(() => register('settings.section', {
        id: SETTINGS_NS, order: 50, label: () => t('LLM Mask'),
      }, MaskPanel, { surface: 'settings' }), 'llm-mask: settings navigation');
      for (const [slot, key] of [
        ['plugins.bundle.config', 'dsh-llm-mask'],
        ['plugins.row.config', 'dsh-llm-mask#llm-mask'],
      ]) ctx.effect(() => ctx.configForms.whileServed([SETTINGS_NS], () =>
        register(slot, { key })), `llm-mask: ${slot}`);
    }

export { SETTINGS_NS, inject, apply, MaskPage, MaskPanel };
