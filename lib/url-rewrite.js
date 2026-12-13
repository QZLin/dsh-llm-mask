function matchRule(pathname, pattern, target) {
    const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : null;
    const matches = prefix !== null
        ? pathname.startsWith(prefix)
        : pathname === pattern || pathname.endsWith(pattern);
    if (!matches)
        return null;
    if (typeof target === 'string')
        return { pathname: target };
    const objectTarget = target && typeof target === 'object' ? target : {};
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
export function rewritePath(pathname, rewrites) {
    for (const [pattern, target] of Object.entries(rewrites)) {
        const rule = matchRule(pathname, pattern, target);
        if (rule !== null)
            return rule;
    }
    return { pathname };
}
