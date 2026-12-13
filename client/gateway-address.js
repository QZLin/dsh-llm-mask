import { validateConfig } from '../lib/config.js'

/** Resolve pasted API addresses into an origin and a separate Provider hint. */
export function resolveGatewayAddress(value, alias = 'name') {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) throw new Error('Enter a Gateway address.')
  if (/[\\\s]/.test(raw) || raw.startsWith('/'))
    throw new Error('Enter a hostname or an absolute HTTP(S) address without spaces or backslashes.')
  const explicitScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
  const candidate = explicitScheme ? raw : `https://${raw}`
  let url
  try { url = new URL(candidate) } catch {
    throw new Error('Enter a valid Gateway hostname or HTTP(S) address.')
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Gateway addresses must use HTTP or HTTPS.')
  if (/[?#]/.test(raw) || url.username || url.password ||
      candidate.slice(candidate.indexOf('//') + 2).split('/')[0].includes('@'))
    throw new Error('Gateway addresses must not contain credentials, query parameters or fragments.')
  if (!/^https?:\/\/[^/]+/i.test(candidate)) throw new Error('Enter a valid Gateway hostname or HTTP(S) address.')
  if (url.hostname === 'internal' || url.hostname.endsWith('.internal'))
    throw new Error('Gateway origins must not use virtual .internal hostnames.')
  // The persisted configuration still satisfies the strict origin contract.
  validateConfig({ gateways: { gateway: { origin: url.origin } }, profiles: {} })
  return { origin: url.origin, pathname: url.pathname,
    providerBaseURL: `https://${alias.trim().toLowerCase() || 'name'}.internal${url.pathname}` }
}
