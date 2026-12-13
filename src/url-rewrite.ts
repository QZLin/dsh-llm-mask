// Adapted from dsh-custom-header (MIT), Copyright (c) 2026 Asaiuta.
// See THIRD_PARTY_NOTICES.md.
/**
 * URL rewriting at the fetch layer.
 *
 * DSH's LLM seam (`GenerateOptions`) exposes no request URL — adapters build
 * it inside the SDK — so the only place to rewrite a path or append a query
 * is one layer below the SDK, at fetch time.
 *
 * The generic `urlRewrites` config (path → new path / extra query) is the
 * whole surface; opencode Zen's `/zen` → `/inference` rewrite does NOT live
 * here, because it may only apply when the *body's* model id is a free one —
 * that decision belongs to the body-patch middleware (`request-pipeline.js`), which
 * rewrites the URL itself before final Gateway routing.
 *
 * Safety: a rewrite applies ONLY when
 *   1. the profile is not `off`,
 *   2. the request hostname is listed in `config.configured virtual Gateway aliases`, and
 *   3. the pathname matches a configured `urlRewrites` rule.
 * Everything else passes through untouched.
 */
/** Match one rewrite rule against a pathname. */
type RewriteResult = { pathname: string, appendQuery?: string }
function matchRule(pathname: string, pattern: string, target: unknown): RewriteResult | null {
    const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : null;
    const matches = prefix !== null
        ? pathname.startsWith(prefix)
        : pathname === pattern || pathname.endsWith(pattern);
    if (!matches)
        return null;
    if (typeof target === 'string')
        return { pathname: target };
    const objectTarget = target && typeof target === 'object' ? target as { path?: unknown, appendQuery?: unknown } : {}
    return {
        pathname: typeof objectTarget.path === 'string' && objectTarget.path.length > 0
            ? objectTarget.path
            : pathname,
        appendQuery: typeof objectTarget.appendQuery === 'string' && objectTarget.appendQuery
            ? objectTarget.appendQuery
            : undefined,
    };
}
/**
 * Project one pathname through the configured rewrite rules.
 * @param pathname - the endpoint pathname to rewrite.
 * @param rewrites - pathname → new path / appendQuery rules.
 * @returns the effective pathname + optional appended query (unchanged path when no rule matches).
 */
export function rewritePath(pathname: string, rewrites: Record<string, unknown>): RewriteResult {
    for (const [pattern, target] of Object.entries(rewrites)) {
        const rule = matchRule(pathname, pattern, target);
        if (rule !== null)
            return rule;
    }
    return { pathname };
}
