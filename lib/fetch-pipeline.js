// Adapted from dsh-custom-header (MIT), Copyright (c) 2026 Asaiuta,
// and @aizigao/pi-fetch-pipeline v1.0.1 (MIT). See THIRD_PARTY_NOTICES.md.
import { AsyncLocalStorage } from 'node:async_hooks';
export const FETCH_PIPELINE_KEY = Symbol.for('dsh-custom-header.fetch.pipeline.v1');
const UPGRADED = Symbol.for('llm-mask.fetch.pipeline.lifecycle.v1');
const GUARDED = Symbol.for('llm-mask.fetch.pipeline.legacy-guard.v1');
const isLegacy = name => name.startsWith('dsh-custom-header-');
const maskActive = state => state.middlewares.some(m => m.name === 'llm-mask-gateway-routing');
function guardLegacy(state, registration) {
    if (!registration || !isLegacy(registration.name) || registration.middleware[GUARDED])
        return registration;
    const original = registration.middleware;
    const guarded = args => maskActive(state) ? args.next(args.input, args.init) : original(args);
    guarded[GUARDED] = true;
    registration.middleware = guarded;
    return registration;
}
export function ensureFetchPipeline() {
    let state = globalThis[FETCH_PIPELINE_KEY];
    if (!state) {
        let underlying = globalThis.fetch;
        if (typeof underlying !== 'function')
            throw new TypeError('llm-mask: global Fetch is unavailable');
        state = { getUnderlyingFetch: () => underlying, setUnderlyingFetch: value => { underlying = value; },
            middlewares: [], installed: false };
        globalThis[FETCH_PIPELINE_KEY] = state;
    }
    const execution = state.executionContext ??= new AsyncLocalStorage();
    if (!state[UPGRADED]) {
        const get = state.getUnderlyingFetch.bind(state);
        const initial = get();
        state.readUnderlyingFetch = get;
        // Older vendored pipelines resolve their terminal Fetch dynamically. During
        // reentry through a captured old wrapper they must reach the original base.
        state.getUnderlyingFetch = () => execution.getStore()?.legacyBase ?? get();
        state.baseFetch = initial;
        const list = state.middlewares;
        for (const registration of list)
            guardLegacy(state, registration);
        state.middlewares = new Proxy(list, { set(target, key, value) {
                return Reflect.set(target, key, key === 'length' ? value : guardLegacy(state, value));
            } });
        state[UPGRADED] = true;
    }
    return state;
}
function compose(state) {
    const execution = state.executionContext;
    const ordered = [...state.middlewares].sort((a, b) => a.priority - b.priority);
    const native = state.readUnderlyingFetch();
    const dispatch = (context, index, input, init) => {
        if (index >= ordered.length)
            return native(input, init);
        const registration = ordered[index];
        if (!state.middlewares.includes(registration) || context.executed.has(registration.name) ||
            (maskActive(state) && isLegacy(registration.name)))
            return dispatch(context, index + 1, input, init);
        context.executed.add(registration.name);
        return registration.middleware({ input, init,
            next: (nextInput, nextInit) => dispatch(context, index + 1, nextInput, nextInit) });
    };
    const patched = (input, init) => {
        const existing = execution.getStore();
        // Reentry through a different captured Pipeline belongs to this outbound
        // chain. A nested call to the current Pipeline is a new HTTP request.
        const context = existing && !existing.entered.has(patched) ? existing
            : { executed: new Set(), entered: new Set(), legacyBase: state.baseFetch };
        context.entered.add(patched);
        return execution.run(context, () => dispatch(context, 0, input, init));
    };
    return patched;
}
export function installFetchPipeline() {
    const state = ensureFetchPipeline();
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
    const owns = typeof state.fetchGetter === 'function' && descriptor?.get === state.fetchGetter;
    if (state.installed && owns) {
        state.patchedFetch = compose(state);
        return state;
    }
    // A plain assignment is handled by our setter; a defineProperty replacement
    // is adopted only on a subsequent installation, never during disposal.
    if (!owns && !state.installed)
        state.setUnderlyingFetch(globalThis.fetch);
    else if (!owns && (state.fetchGetter || globalThis.fetch !== state.patchedFetch))
        state.setUnderlyingFetch(globalThis.fetch);
    state.previousDescriptor = descriptor;
    state.patchedFetch = compose(state);
    state.fetchGetter = () => state.patchedFetch;
    state.fetchSetter = nextFetch => {
        if (nextFetch === state.patchedFetch)
            return;
        if (typeof nextFetch !== 'function')
            throw new TypeError('llm-mask: Fetch must be a function');
        state.setUnderlyingFetch(nextFetch);
        state.patchedFetch = compose(state);
    };
    Object.defineProperty(globalThis, 'fetch', { configurable: true,
        enumerable: descriptor?.enumerable ?? true, get: state.fetchGetter, set: state.fetchSetter });
    state.installed = true;
    return state;
}
function uninstallIfEmpty(state) {
    if (state.middlewares.length) {
        state.patchedFetch = compose(state);
        return;
    }
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
    if (typeof state.fetchGetter === 'function' && descriptor?.get === state.fetchGetter) {
        const previous = state.previousDescriptor;
        const native = state.getUnderlyingFetch();
        // Restore the latest assigned Fetch, retaining later wrappers and their
        // captured chains; removed middleware entries are inactive in those chains.
        if (previous?.set && previous.get !== state.fetchGetter) {
            Object.defineProperty(globalThis, 'fetch', previous);
            previous.set.call(globalThis, native);
        }
        else
            Object.defineProperty(globalThis, 'fetch', { configurable: previous?.configurable ?? true,
                enumerable: previous?.enumerable ?? true, writable: previous?.writable ?? true, value: native });
    }
    state.installed = false;
}
export function registerFetchMiddleware(registration) {
    if (!registration || typeof registration.name !== 'string' || !registration.name ||
        !Number.isFinite(registration.priority) || typeof registration.middleware !== 'function')
        throw new TypeError('llm-mask: invalid Fetch middleware registration');
    const state = ensureFetchPipeline();
    const entry = { ...registration };
    const index = state.middlewares.findIndex(m => m.name === entry.name);
    if (index >= 0)
        state.middlewares.splice(index, 1, entry);
    else
        state.middlewares.push(entry);
    installFetchPipeline();
    return () => {
        const current = state.middlewares.indexOf(entry);
        if (current < 0)
            return;
        state.middlewares.splice(current, 1);
        uninstallIfEmpty(state);
    };
}
