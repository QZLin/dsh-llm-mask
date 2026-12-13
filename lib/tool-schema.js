function ensureRequiredArray(node) {
    if (Array.isArray(node)) {
        let changed = false;
        for (const item of node)
            if (ensureRequiredArray(item))
                changed = true;
        return changed;
    }
    if (typeof node !== 'object' || node === null)
        return false;
    let changed = false;
    if ((node.type === 'object' || node.properties !== undefined) && !Array.isArray(node.required)) {
        node.required = [];
        changed = true;
    }
    for (const value of Object.values(node))
        if (ensureRequiredArray(value))
            changed = true;
    return changed;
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
export function toolSchemaPatch(text) {
    let body;
    try {
        body = JSON.parse(text);
    }
    catch {
        return undefined;
    }
    if (!Array.isArray(body?.tools) || body.tools.length === 0)
        return undefined;
    let changed = false;
    for (const tool of body.tools) {
        // Chat Completions nests the function under `function`; the Responses API
        // puts it at the top level of a `type: "function"` tool. Both carry the
        // same `parameters` JSON Schema, so the fill has to read both shapes —
        // otherwise moving the route to another protocol silently retires it.
        const fn = typeof tool?.function === 'object' && tool.function !== null
            ? tool.function
            : tool?.type === 'function' && typeof tool.name === 'string'
                ? tool
                : undefined;
        if (typeof fn !== 'object' || fn === null || fn.strict === true)
            continue;
        if (typeof fn.parameters !== 'object' || fn.parameters === null)
            continue;
        if (ensureRequiredArray(fn.parameters))
            changed = true;
    }
    return changed ? JSON.stringify(body) : undefined;
}
