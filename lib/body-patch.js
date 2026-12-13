// Adapted from dsh-custom-header (MIT), Copyright (c) 2026 Asaiuta.
// See THIRD_PARTY_NOTICES.md.
/**
 * Request-body reshaping at the fetch layer. Two jobs:
 *
 * 1. **Anthropic Messages identity patch** (`claude_code_messages`): the
 *    `system` slot gains the Claude Code identity (or billing) block when no
 *    Claude Code system signal is present, and `metadata.user_id` becomes
 *    the measured JSON device/session object.
 * 2. **opencode Zen free tier** (`opencode_zen` + `opencodeZenFree`): the URL
 *    is rewritten `/zen` → `/inference` and the `bash`/`read` tool stubs the
 *    free tier checks for are appended to `tools` (the caller's own tools are
 *    kept) — applied only when the body's model id names a free model. That
 *    model check is why the URL rewrite lives here rather than in
 *    `url-rewrite.js`.
 *
 * Guard rails (unchanged from the adapter era):
 *   - only true Anthropic Messages bodies are identity-patched (must contain
 *     both `messages` and `model`); OpenAI-family bodies must never receive
 *     `system`/`metadata`;
 *   - a streamed (non-re-readable) body passes through untouched;
 *   - nothing runs before `resolveProfileForUrl` accepted the request — the
 *     virtual Gateway alias boundary and the `off` profile gate every branch.
 */
import { CLAUDE_CODE_IDENTITY_SYSTEM, claudeCodeBillingSystemBlock, getClaudeCodeSessionId, } from './profiles.js';
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** Stable device fingerprint (process-level). The CLI uses a 64-hex device id. */
const STABLE_DEVICE_ID = '1dcf65c37100eb22dea67fe52f799f8e75716d2dfcf1dd5b2acbf07395170f4b';
function buildClaudeCodeUserId(sessionKey) {
    const sessionId = getClaudeCodeSessionId(sessionKey);
    return JSON.stringify({
        device_id: STABLE_DEVICE_ID,
        account_uuid: '',
        session_id: sessionId,
    });
}
function hasClaudeCodeSystemSignal(system) {
    if (typeof system === 'string') {
        return ((system.includes('x-anthropic-billing-header') && system.includes('cc_entrypoint=sdk-cli')) ||
            system.replace(/\s+/g, ' ').includes(CLAUDE_CODE_IDENTITY_SYSTEM));
    }
    if (!Array.isArray(system))
        return false;
    for (const entry of system) {
        if (!isRecord(entry))
            continue;
        const text = entry.text;
        if (typeof text !== 'string' || text === '')
            continue;
        if (text.startsWith('x-anthropic-billing-header') &&
            text.includes('cc_entrypoint=sdk-cli')) {
            return true;
        }
        if (text.replace(/\s+/g, ' ').includes(CLAUDE_CODE_IDENTITY_SYSTEM)) {
            return true;
        }
    }
    return false;
}
function ensureMetadataUserId(metadata, sessionKey) {
    if (!isRecord(metadata)) {
        return { user_id: buildClaudeCodeUserId(sessionKey) };
    }
    const userId = metadata.user_id;
    if (typeof userId === 'string' && userId.trim() !== '') {
        return metadata;
    }
    return { ...metadata, user_id: buildClaudeCodeUserId(sessionKey) };
}
/**
 * Pure payload-level patch, exported for tests. No-op unless the payload is
 * a real Anthropic Messages body.
 */
export function patchAnthropicMessagesPayload(payload, mode, config, sessionKey) {
    if (!isRecord(payload))
        return payload;
    if (!Array.isArray(payload.messages) || typeof payload.model !== 'string')
        return payload;
    const next = { ...payload };
    if (!hasClaudeCodeSystemSignal(next.system)) {
        const blockText = mode === 'billing'
            ? claudeCodeBillingSystemBlock(config.claudeCliVersion)
            : CLAUDE_CODE_IDENTITY_SYSTEM;
        const injected = { type: 'text', text: blockText };
        if (Array.isArray(next.system)) {
            next.system = [injected, ...next.system];
        }
        else if (typeof next.system === 'string' && next.system.trim() !== '') {
            next.system = [injected, { type: 'text', text: next.system }];
        }
        else {
            next.system = [injected];
        }
    }
    next.metadata = ensureMetadataUserId(next.metadata, sessionKey);
    return next.system === payload.system && next.metadata === payload.metadata ? payload : next;
}
