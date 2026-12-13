import { DEFAULT_ANTHROPIC_BETA, DEFAULT_CLAUDE_CLI_VERSION, DEFAULT_CODEX_CLI_VERSION, DEFAULT_CODEX_DESKTOP_VERSION, DEFAULT_OPENCODE_VERSION } from './defaults.js';
import { isGatewayClientProfileId, isCodexFallbackId } from './types.js';
export const PROFILE_DEFAULTS = Object.freeze({
    claudeSystemBlock: 'identity', claudeCliVersion: DEFAULT_CLAUDE_CLI_VERSION,
    codexCliVersion: DEFAULT_CODEX_CLI_VERSION, codexDesktopVersion: DEFAULT_CODEX_DESKTOP_VERSION,
    anthropicBeta: DEFAULT_ANTHROPIC_BETA, opencodeVersion: DEFAULT_OPENCODE_VERSION,
    opencodeClient: 'cli', opencodeProject: 'global', opencodeZenFree: false,
    codexVariant: 'cli', codexFallback: 'codex', codexFallbackVariant: 'cli',
});
const LEGACY_CODEX_VARIANTS = Object.freeze({
    codex_official: 'cli', codex_tui: 'tui', codex_desktop: 'desktop',
});
export function migrateProfileIdentity(raw) {
    const profile = record(raw, 'profile');
    const result = { ...profile };
    if (LEGACY_CODEX_VARIANTS[result.preset]) {
        if (result.codexVariant === undefined)
            result.codexVariant = LEGACY_CODEX_VARIANTS[result.preset];
        result.preset = 'codex';
    }
    if (LEGACY_CODEX_VARIANTS[result.codexFallback]) {
        if (result.codexFallbackVariant === undefined)
            result.codexFallbackVariant = LEGACY_CODEX_VARIANTS[result.codexFallback];
        result.codexFallback = 'codex';
    }
    return result;
}
function headerMap(raw, field) {
    const headers = record(raw ?? {}, field);
    const names = new Set();
    for (const [header, value] of Object.entries(headers)) {
        if (typeof value !== 'string')
            throw new TypeError(`llm-mask: invalid value for profile header: ${header}`);
        validateHeader(header, value);
        if (names.has(header.toLowerCase()))
            throw new TypeError(`llm-mask: duplicate profile header: ${header}`);
        names.add(header.toLowerCase());
    }
    return { ...headers };
}
export function normalizeProfile(raw) {
    const profile = record(raw, 'profile');
    const result = { ...PROFILE_DEFAULTS, ...profile };
    const migrated = migrateProfileIdentity(profile);
    Object.assign(result, migrated);
    if (result.preset !== undefined && !isGatewayClientProfileId(result.preset))
        throw new TypeError('llm-mask: invalid Client Profile preset');
    if (!isCodexFallbackId(result.codexFallback))
        throw new TypeError('llm-mask: invalid Codex fallback');
    if (!['cli', 'tui', 'desktop'].includes(result.codexVariant))
        throw new TypeError('llm-mask: invalid Codex variant');
    if (!['cli', 'tui', 'desktop'].includes(result.codexFallbackVariant))
        throw new TypeError('llm-mask: invalid Codex fallback variant');
    if (!['identity', 'billing'].includes(result.claudeSystemBlock))
        throw new TypeError('llm-mask: invalid Claude system block');
    if (typeof result.opencodeZenFree !== 'boolean')
        throw new TypeError('llm-mask: opencodeZenFree must be a boolean');
    for (const key of ['claudeCliVersion', 'codexCliVersion', 'codexDesktopVersion', 'anthropicBeta',
        'opencodeVersion', 'opencodeClient', 'opencodeProject']) {
        if (typeof result[key] !== 'string' || !result[key].trim())
            throw new TypeError(`llm-mask: invalid ${key}`);
        validateHeader('x-profile-option', result[key]);
    }
    result.headers = headerMap(profile.headers, 'headers');
    result.extraHeaders = headerMap(profile.extraHeaders, 'extraHeaders');
    result.removeHeaders = profile.removeHeaders ?? [];
    if (!Array.isArray(result.removeHeaders))
        throw new TypeError('llm-mask: removeHeaders must be a list');
    for (const header of result.removeHeaders) {
        if (typeof header !== 'string')
            throw new TypeError('llm-mask: header name must be a string');
        validateHeader(header, undefined);
    }
    result.removeHeaders = [...result.removeHeaders];
    result.urlRewrites = { ...record(profile.urlRewrites ?? {}, 'urlRewrites') };
    for (const [pattern, target] of Object.entries(result.urlRewrites)) {
        if (!pattern.startsWith('/') || /[\x00-\x20?#\\]/.test(pattern) || pattern.slice(0, -1).includes('*'))
            throw new TypeError('llm-mask: invalid URL rewrite pattern');
        const rule = typeof target === 'string' ? { path: target } : record(target, 'URL rewrite');
        if (rule.path !== undefined && (typeof rule.path !== 'string' || !rule.path.startsWith('/') ||
            rule.path.startsWith('//') || /[?#\\\x00-\x20]/.test(rule.path)))
            throw new TypeError('llm-mask: URL rewrite target must be an absolute path');
        if (rule.appendQuery !== undefined && (typeof rule.appendQuery !== 'string' || /[#\x00-\x20]/.test(rule.appendQuery)))
            throw new TypeError('llm-mask: invalid appended query');
        if (rule.path === undefined && rule.appendQuery === undefined)
            throw new TypeError('llm-mask: empty URL rewrite rule');
        result.urlRewrites[pattern] = typeof target === 'string' ? target : { ...rule };
    }
    return result;
}
export const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const headerPattern = /^[!#$%&'*+.^_`|~0-9a-z-]+$/i;
export const protectedHeaders = new Set([
    'host', 'content-length', 'transfer-encoding', 'connection', 'keep-alive',
    'proxy-connection', 'te', 'trailer', 'upgrade', 'authorization',
    'proxy-authorization', 'proxy-authenticate', 'http2-settings', 'cookie', 'set-cookie', 'x-api-key', 'api-key',
]);
export function resolveVolatile(value) {
    return value && typeof value.get === 'function' ? value.get() : value;
}
function record(value, field) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new TypeError(`llm-mask: ${field} must be a mapping`);
    return value;
}
function validateHeader(key, value) {
    if (!headerPattern.test(key) || protectedHeaders.has(key.toLowerCase()))
        throw new TypeError(`llm-mask: invalid or protected profile header: ${key}`);
    if (value !== undefined && (typeof value !== 'string' || /[\x00-\x08\x0a-\x1f\x7f]/.test(value)))
        throw new TypeError(`llm-mask: invalid value for profile header: ${key}`);
    if (value !== undefined)
        new Headers([[key, value]]);
}
/** Validate and snapshot live configuration before dispatching a mapped request. */
export function validateConfig(config, { allowUnresolvedProfiles = false } = {}) {
    const profiles = new Map();
    for (const [key, raw] of Object.entries(record(resolveVolatile(config.profiles) ?? {}, 'profiles'))) {
        if (!key.trim())
            throw new TypeError('llm-mask: profile name must not be empty');
        profiles.set(key, normalizeProfile(raw));
    }
    const gateways = new Map();
    for (const [alias, raw] of Object.entries(record(resolveVolatile(config.gateways) ?? {}, 'gateways'))) {
        if (!labelPattern.test(alias))
            throw new TypeError(`llm-mask: invalid Gateway alias: ${alias}`);
        const key = alias.toLowerCase();
        if (gateways.has(key))
            throw new TypeError(`llm-mask: duplicate Gateway alias: ${alias}`);
        const gateway = record(raw, 'Gateway');
        const invalidOrigin = reason => new TypeError(`llm-mask: invalid Gateway origin: ${alias}; ${reason}`);
        if (typeof gateway.origin !== 'string')
            throw invalidOrigin('expected an HTTP(S) origin string');
        if (gateway.origin !== gateway.origin.trim())
            throw invalidOrigin('remove surrounding whitespace');
        let origin;
        try {
            origin = new URL(gateway.origin);
        }
        catch {
            throw invalidOrigin('include a valid http:// or https:// scheme and hostname');
        }
        if (!['http:', 'https:'].includes(origin.protocol))
            throw invalidOrigin('only HTTP and HTTPS are supported');
        if (origin.username || origin.password)
            throw invalidOrigin('keep credentials in your Provider configuration');
        if (origin.search || origin.hash || /[?#]/.test(gateway.origin))
            throw invalidOrigin('remove query parameters and fragments');
        if (origin.pathname !== '/')
            throw invalidOrigin('use only scheme, hostname and port; put the API path in your Provider baseURL');
        if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(gateway.origin))
            throw invalidOrigin('use an absolute HTTP(S) origin without spaces, backslashes or credentials');
        if (origin.hostname === 'internal' || origin.hostname.endsWith('.internal'))
            throw new TypeError(`llm-mask: Gateway origin must not use .internal: ${alias}`);
        if (gateway.profile !== undefined && !allowUnresolvedProfiles && !profiles.has(gateway.profile))
            throw new TypeError(`llm-mask: unknown Client Profile: ${gateway.profile}`);
        const compatibility = record(gateway.compatibility ?? {}, 'compatibility');
        if (compatibility.requiredArray !== undefined && typeof compatibility.requiredArray !== 'boolean')
            throw new TypeError('llm-mask: requiredArray must be a boolean');
        gateways.set(key, { origin, profile: profiles.get(gateway.profile), requiredArray: compatibility.requiredArray === true });
    }
    return gateways;
}
