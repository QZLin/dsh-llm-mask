import z from '@deepseek-ai/schemastery'

const name = 'llm-mask'
const SETTINGS_NAMESPACE = 'llm-mask'
const Config = z.object({
  gateways: z.transform(z.dict(z.object({
    origin: z.string(),
    profile: z.string(),
    compatibility: z.object({ requiredArray: z.boolean().default(false) }).default({}),
  })), gateways => { validateConfig({ gateways, profiles: {} }, { allowUnresolvedProfiles: true }); return gateways }).default({}).volatile(),
  profiles: z.transform(z.dict(z.object({
    headers: z.dict(z.string()).default({}),
    removeHeaders: z.array(z.string()).default([]),
  })), profiles => { validateConfig({ gateways: {}, profiles }); return profiles }).default({}).volatile(),
})

const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
const headerPattern = /^[!#$%&'*+.^_`|~0-9a-z-]+$/i
const protectedHeaders = new Set([
  'host', 'content-length', 'transfer-encoding', 'connection', 'keep-alive',
  'proxy-connection', 'te', 'trailer', 'upgrade', 'authorization',
  'proxy-authorization', 'proxy-authenticate', 'http2-settings', 'cookie', 'set-cookie', 'x-api-key', 'api-key',
])
function resolveVolatile(value) {
  return value && typeof value.get === 'function' ? value.get() : value
}
function record(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new TypeError(`llm-mask: ${field} must be a mapping`)
  return value
}
function validateHeader(key, value) {
  if (!headerPattern.test(key) || protectedHeaders.has(key.toLowerCase()))
    throw new TypeError(`llm-mask: invalid or protected profile header: ${key}`)
  if (value !== undefined && (typeof value !== 'string' || /[\x00-\x08\x0a-\x1f\x7f]/.test(value)))
    throw new TypeError(`llm-mask: invalid value for profile header: ${key}`)
  if (value !== undefined) new Headers([[key, value]])
}
/** Validate and snapshot live configuration before dispatching a mapped request. */
function validateConfig(config, { allowUnresolvedProfiles = false } = {}) {
  const profiles = new Map()
  for (const [key, raw] of Object.entries(record(resolveVolatile(config.profiles) ?? {}, 'profiles'))) {
    if (!key.trim()) throw new TypeError('llm-mask: profile name must not be empty')
    const profile = record(raw, 'profile')
    const headers = Object.entries(record(profile.headers ?? {}, 'headers'))
    const names = new Set()
    for (const [header, value] of headers) {
      if (typeof value !== 'string') throw new TypeError(`llm-mask: invalid value for profile header: ${header}`)
      validateHeader(header, value)
      if (names.has(header.toLowerCase())) throw new TypeError(`llm-mask: duplicate profile header: ${header}`)
      names.add(header.toLowerCase())
    }
    const removeHeaders = profile.removeHeaders ?? []
    if (!Array.isArray(removeHeaders)) throw new TypeError('llm-mask: removeHeaders must be a list')
    for (const header of removeHeaders) {
      if (typeof header !== 'string') throw new TypeError('llm-mask: header name must be a string')
      validateHeader(header)
    }
    profiles.set(key, { headers, removeHeaders: [...removeHeaders] })
  }
  const gateways = new Map()
  for (const [alias, raw] of Object.entries(record(resolveVolatile(config.gateways) ?? {}, 'gateways'))) {
    if (!labelPattern.test(alias)) throw new TypeError(`llm-mask: invalid Gateway alias: ${alias}`)
    const key = alias.toLowerCase()
    if (gateways.has(key)) throw new TypeError(`llm-mask: duplicate Gateway alias: ${alias}`)
    const gateway = record(raw, 'Gateway')
    let origin
    try { origin = new URL(gateway.origin) } catch { throw new TypeError(`llm-mask: invalid Gateway origin: ${alias}`) }
    if (typeof gateway.origin !== 'string' || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(gateway.origin) ||
        !['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password ||
        origin.pathname !== '/' || origin.search || origin.hash || /[?#]/.test(gateway.origin))
      throw new TypeError(`llm-mask: invalid Gateway origin: ${alias}`)
    if (origin.hostname === 'internal' || origin.hostname.endsWith('.internal'))
      throw new TypeError(`llm-mask: Gateway origin must not use .internal: ${alias}`)
    if (gateway.profile !== undefined && !allowUnresolvedProfiles && !profiles.has(gateway.profile))
      throw new TypeError(`llm-mask: unknown Client Profile: ${gateway.profile}`)
    const compatibility = record(gateway.compatibility ?? {}, 'compatibility')
    if (compatibility.requiredArray !== undefined && typeof compatibility.requiredArray !== 'boolean')
      throw new TypeError('llm-mask: requiredArray must be a boolean')
    gateways.set(key, { origin, profile: profiles.get(gateway.profile), requiredArray: compatibility.requiredArray === true })
  }
  return gateways
}

function ensureRequiredArray(node) {
  if (Array.isArray(node)) {
    let changed = false
    for (const item of node) if (ensureRequiredArray(item)) changed = true
    return changed
  }
  if (typeof node !== 'object' || node === null) return false
  let changed = false
  if ((node.type === 'object' || node.properties !== undefined) && !Array.isArray(node.required)) {
    node.required = []
    changed = true
  }
  for (const value of Object.values(node)) if (ensureRequiredArray(value)) changed = true
  return changed
}

/**
 * Patch the `tools` of one outbound JSON request body for strict upstreams.
 *
 * @param {string} text - the request body as serialized by the provider SDK.
 * @returns {string | undefined} the re-serialized body when any tool schema
 *   changed, and undefined when the body should pass through byte-for-byte
 *   (unparsable, no tools, nothing to fill, or a `strict: true` tool, whose
 *   `required` must instead name every property and is left to its author).
 */
function toolSchemaPatch(text) {
  let body
  try {
    body = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!Array.isArray(body?.tools) || body.tools.length === 0) return undefined
  let changed = false
  for (const tool of body.tools) {
    // Chat Completions nests the function under `function`; the Responses API
    // puts it at the top level of a `type: "function"` tool. Both carry the
    // same `parameters` JSON Schema, so the fill has to read both shapes —
    // otherwise moving the route to another protocol silently retires it.
    const fn =
      typeof tool?.function === 'object' && tool.function !== null
        ? tool.function
        : tool?.type === 'function' && typeof tool.name === 'string'
          ? tool
          : undefined
    if (typeof fn !== 'object' || fn === null || fn.strict === true) continue
    if (typeof fn.parameters !== 'object' || fn.parameters === null) continue
    if (ensureRequiredArray(fn.parameters)) changed = true
  }
  return changed ? JSON.stringify(body) : undefined
}


function urlOf(input) {
  try { return new URL(input instanceof Request ? input.url : input) } catch { return undefined }
}

/** Intercept final application headers; the captured Fetch retains transport ownership. */
function fenceFetch(native, current) {
  return async function maskFetch(input, init) {
    const url = urlOf(input)
    if (!url || !url.hostname.toLowerCase().endsWith('.internal')) return native(input, init)
    const alias = url.hostname.slice(0, -9)
    if (!labelPattern.test(alias)) return native(input, init)
    const gateway = validateConfig(current()).get(alias.toLowerCase())
    if (!gateway) throw new TypeError(`llm-mask: unconfigured Gateway alias: ${alias}.internal`)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new TypeError('llm-mask: virtual Gateway URL must use HTTP(S) without credentials')
    const isRequest = input instanceof Request
    const headers = new Headers(init?.headers !== undefined ? init.headers : isRequest ? input.headers : undefined)
    if (gateway.profile) {
      for (const key of gateway.profile.removeHeaders) headers.delete(key)
      for (const [key, value] of gateway.profile.headers) headers.set(key, value)
    }
    const target = new URL(url)
    target.protocol = gateway.origin.protocol
    target.hostname = gateway.origin.hostname
    target.port = gateway.origin.port
    target.username = ''
    target.password = ''
    let options = { ...init, headers }
    const type = headers.get('content-type') ?? ''
    if (gateway.requiredArray && typeof init?.body === 'string' &&
        /^(?:application\/(?:[\w.+-]+\+)?json)(?:\s*;|$)/i.test(type)) {
      const body = toolSchemaPatch(init.body)
      if (body !== undefined) {
        options.body = body
        headers.delete('content-length')
      }
    }
    if (isRequest) {
      // Copy Request options without cloning, reading or transferring its body.
      options = {
        method: input.method, body: input.body, signal: input.signal,
        credentials: input.credentials, cache: input.cache, redirect: input.redirect,
        referrer: input.referrer, referrerPolicy: input.referrerPolicy,
        integrity: input.integrity, keepalive: input.keepalive, mode: input.mode,
        ...Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)),
      }
      if (init?.body === null) options.body = input.body
      if (input.bodyUsed || input.body?.locked)
        throw new TypeError('llm-mask: Request body is already used or locked')
    }
    if (options.body instanceof ReadableStream) options.duplex = 'half'
    return native(target, options)
  }
}

function apply(ctx, config) {
  validateConfig(config)
  ctx.effect(() => {
    const previous = globalThis.fetch
    if (typeof previous !== 'function') throw new TypeError('llm-mask: global Fetch is unavailable')
    const wrapped = fenceFetch(previous, () => config)
    globalThis.fetch = wrapped
    return () => { if (globalThis.fetch === wrapped) globalThis.fetch = previous }
  })
}

export { name, SETTINGS_NAMESPACE, Config, apply, fenceFetch, validateConfig, toolSchemaPatch }
