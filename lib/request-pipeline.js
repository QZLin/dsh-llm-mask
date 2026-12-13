import { AsyncLocalStorage } from 'node:async_hooks';
import { labelPattern, validateConfig } from './config.js';
import { resolveProfileForUrl, isAnthropicMessagesUrl } from './profiles.js';
import { rewritePath } from './url-rewrite.js';
import { patchAnthropicMessagesPayload } from './body-patch.js';
import { isOpencodeFreeModel, patchOpencodeZenFreeBody, rewriteOpencodeZenUrl } from './opencode-zen.js';
import { toolSchemaPatch } from './tool-schema.js';
import { sessionKeyOf, streamIdentityContext } from './session-context.js';
const requests = new AsyncLocalStorage();
const urlOf = input => { try {
    return new URL(input instanceof Request ? input.url : input);
}
catch {
    return undefined;
} };
const jsonType = headers => /^(?:application\/(?:[\w.+-]+\+)?json)(?:\s*;|$)/i.test(headers.get('content-type') ?? '');
function requestOptions(input, init) {
    if (!(input instanceof Request))
        return { ...init };
    if (init?.body == null && (input.bodyUsed || input.body?.locked))
        throw new TypeError('llm-mask: Request body is already used or locked');
    const options = { method: input.method, body: input.body, signal: input.signal,
        credentials: input.credentials, cache: input.cache, redirect: input.redirect,
        referrer: input.referrer, referrerPolicy: input.referrerPolicy, integrity: input.integrity,
        keepalive: input.keepalive, mode: input.mode,
        ...Object.fromEntries(Object.entries(init ?? {}).filter(([, value]) => value !== undefined)),
    };
    if (init?.body === null)
        options.body = input.body;
    return options;
}
function scoped(operation) {
    return async ({ input, init, next }) => {
        const packet = requests.getStore();
        if (!packet || urlOf(input)?.hostname !== packet.hostname)
            return next(input, init);
        packet.url = urlOf(input);
        packet.options = input instanceof Request ? requestOptions(input, init) : { ...init };
        packet.options.headers = new Headers(packet.options.headers);
        operation(packet);
        return next(packet.url, packet.options);
    };
}
function readableJson(options) {
    if (!jsonType(options.headers))
        return undefined;
    const body = options.body;
    let text;
    if (typeof body === 'string')
        text = body;
    else if (body instanceof ArrayBuffer)
        text = new TextDecoder('utf-8', { fatal: true }).decode(body);
    else if (ArrayBuffer.isView(body))
        text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
    if (text === undefined)
        return undefined;
    try {
        return { text, payload: JSON.parse(text) };
    }
    catch {
        return undefined;
    }
}
function changeBody(packet, body) {
    packet.options.body = body;
    packet.options.headers.delete('content-length');
}
/** Ordered request stages. All Profile decisions use the virtual Gateway URL. */
export function createGatewayMiddlewares(current) {
    return [
        { name: 'llm-mask-gateway-context', priority: 4, middleware: async ({ input, init, next }) => {
                const url = urlOf(input);
                if (!url || !url.hostname.endsWith('.internal'))
                    return next(input, init);
                const alias = url.hostname.slice(0, -9);
                if (!labelPattern.test(alias))
                    return next(input, init);
                const gateway = validateConfig(current()).get(alias.toLowerCase());
                if (!gateway)
                    throw new TypeError(`llm-mask: unconfigured Gateway alias: ${alias}.internal`);
                if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
                    throw new TypeError('llm-mask: virtual Gateway URL must use HTTP(S) without credentials');
                const options = requestOptions(input, init);
                options.headers = new Headers(init?.headers !== undefined ? init.headers : input instanceof Request ? input.headers : undefined);
                const profile = gateway.profile?.preset === 'off' ? undefined : gateway.profile;
                const packet = { url, hostname: url.hostname, options, gateway, profile,
                    originalStringBody: typeof init?.body === 'string', sessionKey: sessionKeyOf() };
                const stream = streamIdentityContext.getStore();
                if (stream)
                    stream.profiles.add(profile?.preset ?? 'custom');
                return requests.run(packet, () => next(url, options));
            } },
        { name: 'llm-mask-url-rewrite', priority: 5, middleware: scoped(packet => {
                if (!packet.profile)
                    return;
                const rule = rewritePath(packet.url.pathname, packet.profile.urlRewrites);
                packet.url.pathname = rule.pathname;
                if (rule.appendQuery)
                    packet.url.search = packet.url.search ? `${packet.url.search}&${rule.appendQuery}` : `?${rule.appendQuery}`;
                packet.identity = resolveProfileForUrl(packet.profile.preset, packet.url, packet.profile, packet.sessionKey);
            }) },
        { name: 'llm-mask-header-strip', priority: 6, middleware: scoped(packet => {
                if (!packet.profile)
                    return;
                for (const key of [...(packet.identity?.dropHeaders ?? []), ...packet.profile.removeHeaders])
                    packet.options.headers.delete(key);
            }) },
        { name: 'llm-mask-header-inject', priority: 7, middleware: scoped(packet => {
                if (!packet.profile)
                    return;
                for (const bag of [packet.identity?.headers ?? {}, packet.profile.extraHeaders, packet.profile.headers])
                    for (const [key, value] of Object.entries(bag))
                        packet.options.headers.set(key, value);
            }) },
        { name: 'llm-mask-body-patch', priority: 8, middleware: scoped(packet => {
                if (!packet.identity)
                    return;
                let parsed;
                try {
                    parsed = readableJson(packet.options);
                }
                catch {
                    return;
                }
                if (!parsed)
                    return;
                let { payload } = parsed;
                if (packet.identity.id === 'opencode_zen' && packet.profile.opencodeZenFree &&
                    payload && !Array.isArray(payload) && typeof payload.model === 'string' &&
                    Array.isArray(payload.messages) && /\/chat\/completions\/?$/.test(packet.url.pathname) && isOpencodeFreeModel(payload.model)) {
                    packet.url = rewriteOpencodeZenUrl(new URL(packet.url));
                    const patched = patchOpencodeZenFreeBody(payload);
                    if (JSON.stringify(patched) !== JSON.stringify(payload))
                        changeBody(packet, JSON.stringify(patched));
                }
                else if (packet.identity.patchAnthropicBody && isAnthropicMessagesUrl(packet.url)) {
                    payload = patchAnthropicMessagesPayload(payload, packet.profile.claudeSystemBlock, packet.profile, packet.sessionKey);
                    if (payload !== parsed.payload)
                        changeBody(packet, JSON.stringify(payload));
                }
            }) },
        { name: 'llm-mask-required-array', priority: 9, middleware: scoped(packet => {
                if (!packet.gateway.profile || !packet.gateway.requiredArray || !packet.originalStringBody || !jsonType(packet.options.headers) ||
                    typeof packet.options.body !== 'string')
                    return;
                const body = toolSchemaPatch(packet.options.body);
                if (body !== undefined)
                    changeBody(packet, body);
            }) },
        { name: 'llm-mask-gateway-routing', priority: 1000, middleware: scoped(packet => {
                packet.url.protocol = packet.gateway.origin.protocol;
                packet.url.hostname = packet.gateway.origin.hostname;
                packet.url.port = packet.gateway.origin.port;
                if (packet.options.body instanceof ReadableStream)
                    packet.options.duplex = 'half';
            }) },
    ];
}
/** Standalone composition for tests and embedders; production uses the shared Pipeline. */
export function fenceFetch(native, current) {
    const stages = createGatewayMiddlewares(current);
    const at = (index, input, init) => index === stages.length ? native(input, init)
        : stages[index].middleware({ input, init, next: (url, options) => at(index + 1, url, options) });
    return (input, init) => at(0, input, init);
}
