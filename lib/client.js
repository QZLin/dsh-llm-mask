window.__ModuleLoader__.load({
  id: 'dsh-llm-mask',
  factory: (require) => {
    const React = require('react');
    const { SettingsForm } = require('@deepseek-ai/dsh-client-ui-primitives');
    const h = React.createElement;
    const SETTINGS_NS = 'llm-mask';
    const inject = ['slots', 'locale', 'configForms'];
    function MaskPage({ maskForm, view }) {
      const state = React.useSyncExternalStore(
        React.useCallback(listener => maskForm.subscribe(listener), [maskForm]),
        () => maskForm.getSnapshot(),
      );
      const [draft, setDraft] = React.useState(null);
      const [saving, setSaving] = React.useState(false);
      const [error, setError] = React.useState('');
      if (view === 'summary') return 'Virtual Gateway routing and HTTP Client Profiles.';
      if (state.status === 'loading') return 'Loading settings…';
      if (state.status === 'unavailable') return 'Plugin is unavailable.';
      const value = draft ?? {
        gateways: Object.entries(state.value?.gateways ?? {}).map(([name, row]) => ({ name, ...row })),
        profiles: Object.entries(state.value?.profiles ?? {}).map(([name, row]) => ({
          name, headers: Object.entries(row.headers ?? {}).map(([key, value]) => ({ key, value })),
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
      const input = (label, val, onChange) => h('label', {}, label, h('input', {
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
            return [row.name, { headers: Object.fromEntries(row.headers.map(x => [x.key, x.value])),
              removeHeaders: row.removeHeaders.split('\n').map(x => x.trim()).filter(Boolean) }];
          }));
          const headerPattern = /^[!#$%&'*+.^_`|~0-9a-z-]+$/i;
          const protectedHeaders = new Set(['host', 'content-length', 'transfer-encoding', 'connection',
            'keep-alive', 'proxy-connection', 'te', 'trailer', 'upgrade', 'authorization',
            'proxy-authorization', 'proxy-authenticate', 'http2-settings', 'cookie', 'set-cookie', 'x-api-key', 'api-key']);
          for (const [alias, gateway] of Object.entries(gateways)) {
            if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(alias)) throw Error('Invalid Gateway alias.');
            const url = new URL(gateway.origin);
            if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(gateway.origin) || url.username || url.password ||
              url.pathname !== '/' || url.hostname === 'internal' || url.hostname.endsWith('.internal'))
              throw Error('Gateway must be an HTTP(S) origin without credentials, path, query or fragment.');
            if (gateway.profile && !Object.hasOwn(profiles, gateway.profile)) throw Error('Unknown Client Profile.');
          }
          for (const profile of Object.values(profiles)) {
            for (const key of [...Object.keys(profile.headers), ...profile.removeHeaders]) {
              if (!headerPattern.test(key) || protectedHeaders.has(key.toLowerCase())) throw Error('Invalid or protected profile header.');
            }
            for (const val of Object.values(profile.headers)) {
              if (/[\x00-\x08\x0a-\x1f\x7f]/.test(val) || /[^\x00-\xff]/.test(val)) throw Error('Invalid header value.');
            }
          }
          const accepted = await maskForm.mutate([
            { op: 'set', path: ['gateways'], value: gateways },
            { op: 'set', path: ['profiles'], value: profiles },
          ], state.revision);
          if (accepted) setDraft(null);
          else setError('Settings were rejected. Check aliases, origins and profiles.');
        } catch (error) { setError(error.message); }
        finally { setSaving(false); }
      };
      return h(SettingsForm, {
        labels: { unavailable: 'Plugin is unavailable.', readOnly: 'Settings are read-only.',
          saveFailed: 'Settings were rejected.', save: 'Save', saving: 'Saving…' },
        state: { available: true, writable: !disabled, dirty: draft !== null, invalid: false,
          saving, failed: Boolean(error) }, onSave: save,
        onDiscard: () => { setDraft(null); setError(''); },
      },
      h('h3', {}, 'Gateways'),
      ...value.gateways.map((row, i) => h('fieldset', { key: i, disabled },
        input('Gateway name', row.name, name => update('gateways', i, { name })),
        h('p', {}, `${row.name || 'name'}.internal`),
        input('Gateway origin', row.origin, origin => update('gateways', i, { origin })),
        h('label', {}, 'Client Profile', h('select', { 'aria-label': 'Client Profile', value: row.profile ?? '',
          onChange: e => update('gateways', i, { profile: e.target.value }) },
          h('option', { value: '' }, 'None'),
          ...value.profiles.map(p => h('option', { key: p.name, value: p.name }, p.name)))),
        h('label', {}, h('input', { type: 'checkbox', checked: row.compatibility?.requiredArray === true,
          onChange: e => update('gateways', i, { compatibility: { requiredArray: e.target.checked } }) }),
          'Fill missing tool required arrays (JSON string bodies only)'),
        h('button', { type: 'button', onClick: () => remove('gateways', i) }, 'Remove Gateway'))),
      h('button', { type: 'button', disabled, onClick: () => add('gateways', { name: '', origin: '', profile: '' }) }, 'Add Gateway'),
      h('h3', {}, 'Client Profiles'),
      h('p', {}, 'Application headers only. Keep credentials in your existing provider.'),
      ...value.profiles.map((row, i) => h('fieldset', { key: i, disabled },
        input('Profile name', row.name, name => update('profiles', i, { name })),
        ...row.headers.map((header, j) => h('div', { key: j },
          input('Header name', header.key, key => update('profiles', i, {
            headers: row.headers.map((x, k) => k === j ? { ...x, key } : x) })),
          input('Header value', header.value, val => update('profiles', i, {
            headers: row.headers.map((x, k) => k === j ? { ...x, value: val } : x) })),
          h('button', { type: 'button', onClick: () => update('profiles', i, {
            headers: row.headers.filter((_, k) => k !== j) }) }, 'Remove header'))),
        h('button', { type: 'button', onClick: () => update('profiles', i, {
          headers: [...row.headers, { key: 'user-agent', value: '' }] }) }, 'Add header'),
        h('label', {}, 'Remove headers (one per line)', h('textarea', {
          'aria-label': 'Remove headers', value: row.removeHeaders,
          onChange: e => update('profiles', i, { removeHeaders: e.target.value }) })),
        h('button', { type: 'button', onClick: () => remove('profiles', i) }, 'Remove Profile'))),
      h('button', { type: 'button', disabled, onClick: () => add('profiles', { name: '', headers: [], removeHeaders: '' }) }, 'Add Profile'),
      error && h('p', { role: 'alert' }, error));
    }
    function apply(ctx) {
      const form = ctx.configForms.get(SETTINGS_NS);
      for (const [slot, options] of [
        ['plugins.bundle.config', { key: 'dsh-llm-mask' }],
        ['plugins.row.config', { key: 'dsh-llm-mask#llm-mask' }],
        ['plugins.item', { id: SETTINGS_NS, order: 30, label: () => 'LLM Mask' }],
      ]) ctx.effect(() => ctx.configForms.whileServed([SETTINGS_NS], () =>
        ctx.slots.inject(slot, () => ctx.slots.register({ ...options, name: slot,
          inject: () => ({ maskForm: form }) }, MaskPage))), `llm-mask: ${slot}`);
    }
    return { SETTINGS_NS, inject, apply, MaskPage };
  },
});
