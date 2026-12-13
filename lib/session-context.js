// Adapted from dsh-custom-header (MIT), Copyright (c) 2026 Asaiuta.
// See THIRD_PARTY_NOTICES.md.
/**
 * Per-agent-request session context propagation.
 *
 * The fetch middleware sees only the request URL, never the DSH
 * `GenerateOptions.sessionId` that names the agent conversation. Real Codex
 * / Claude Code keep session-scoped ids (`x-opencode-session`,
 * `X-Claude-Code-Session-Id`) per conversation, so sharing one process-wide
 * id across concurrent DSH agents would leak identity between sessions.
 *
 * The `llm/stream` waterfall observer runs every iteration of the adapter's
 * stream inside `AsyncLocalStorage.run({ sessionId })`; since adapters issue
 * provider fetches while iterating, those fetches inherit the context, and
 * the fetch middlewares read it back via `getStore()`. Requests outside the
 * LLM seam (model discovery, etc.) have no store and fall back to a
 * process-stable "default" session.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
/** Carries the DSH session key (String(sessionId), '' when absent). */
const SESSION_CONTEXT_KEY = Symbol.for('llm-mask.session.context.v1');
export const requestSessionContext = globalThis[SESSION_CONTEXT_KEY] ??= new AsyncLocalStorage();
/** Current request's session key for the fetch middlewares. */
export function sessionKeyOf() {
    return requestSessionContext.getStore();
}
/** Tracks which Gateway identities a single stream used for scoped diagnostics. */
const STREAM_IDENTITY_KEY = Symbol.for('llm-mask.stream.identity.context.v1');
export const streamIdentityContext = globalThis[STREAM_IDENTITY_KEY] ??= new AsyncLocalStorage();
/** Run stream construction and every iterator operation in the conversation context. */
export function wrapSessionStream(options, next, observe = result => result) {
    const sessionKey = String(options?.sessionId ?? '');
    const identity = { profiles: new Set() };
    const run = operation => requestSessionContext.run(sessionKey, () => streamIdentityContext.run(identity, operation));
    const inner = run(next);
    const iterator = run(() => inner[Symbol.asyncIterator]());
    const done = () => ({ done: true, value: undefined });
    const invoke = (method, value) => {
        try {
            return Promise.resolve(run(() => {
                if (method === 'throw' && !iterator.throw)
                    return Promise.reject(value);
                return iterator[method]?.(value) ?? done();
            })).then(result => observe(result, identity));
        }
        catch (error) {
            return Promise.reject(error);
        }
    };
    return { [Symbol.asyncIterator]() { return this; },
        next: value => invoke('next', value), return: value => invoke('return', value), throw: error => invoke('throw', error) };
}
