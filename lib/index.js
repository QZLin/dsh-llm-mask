import z from '@deepseek-ai/schemastery';
import { validateConfig, labelPattern, protectedHeaders } from './config.js';
import { registerFetchMiddleware } from './fetch-pipeline.js';
import { createGatewayMiddlewares } from './request-pipeline.js';
import { wrapSessionStream } from './session-context.js';
import { format403Hint } from './response-hints.js';
const name = 'llm-mask';
const SETTINGS_NAMESPACE = 'llm-mask';
// Config schemas cross the settings wire. Keep them declarative: serialized
// transform callbacks cannot access this module's validation functions.
const headerName = z.string().pattern(new RegExp("^(?!(?:" + [...protectedHeaders].join('|') + ")$)[!#$%&'*+.^_`|~0-9a-z-]+$", 'i'));
const headerValue = () => z.string().pattern(/^[\x09\x20-\x7e\x80-\xff]*$/);
const optionValue = () => z.string().pattern(/^(?=.*\S)[\x09\x20-\x7e\x80-\xff]+$/);
const choices = values => z.union(values.map(value => z.const(value)));
const rewritePath = () => z.string().pattern(/^\/(?!\/)[^?#\\\x00-\x20]*$/);
const Config = z.object({
    gateways: z.dict(z.object({
        origin: z.string().pattern(/^https?:\/\/[^/?#@\\\s]+\/?$/i), profile: z.string(),
        compatibility: z.object({ requiredArray: z.boolean().default(false) }).default({}),
    }), z.string().pattern(labelPattern)).default({}).volatile(),
    profiles: z.dict(z.object({
        preset: choices(['off', 'auto', 'codex', 'codex_official', 'codex_tui', 'codex_desktop',
            'codex_claude_plugin', 'pi_agent', 'claude_code_messages', 'opencode_zen']),
        codexVariant: choices(['cli', 'tui', 'desktop']),
        codexCliVersion: optionValue(), codexDesktopVersion: optionValue(),
        claudeCliVersion: optionValue(), anthropicBeta: optionValue(),
        claudeSystemBlock: choices(['identity', 'billing']),
        opencodeVersion: optionValue(), opencodeClient: optionValue(), opencodeProject: optionValue(),
        opencodeZenFree: z.boolean(),
        codexFallback: choices(['codex', 'codex_official', 'codex_tui', 'codex_desktop', 'codex_claude_plugin']),
        codexFallbackVariant: choices(['cli', 'tui', 'desktop']),
        headers: z.dict(headerValue(), headerName).default({}),
        removeHeaders: z.array(headerName).default([]),
        extraHeaders: z.dict(headerValue(), headerName).default({}),
        urlRewrites: z.dict(z.union([rewritePath(), z.object({
                path: rewritePath(), appendQuery: z.string().pattern(/^[^#\x00-\x20]*$/),
            })])).default({}),
    })).default({}).volatile(),
});
function apply(ctx, config) {
    validateConfig(config);
    ctx.effect(() => {
        const disposers = createGatewayMiddlewares(() => config).map(registerFetchMiddleware);
        return () => { for (const dispose of disposers.reverse())
            dispose(); };
    });
    if (typeof ctx.on === 'function')
        ctx.on('llm/stream', function (options, next) {
            return wrapSessionStream(options, next, (result, identity) => {
                const chunk = result.done ? undefined : result.value;
                const failure = chunk?.type === 'finish' && ['error', 'aborted'].includes(chunk.reason?.kind) ? chunk.reason.failure : undefined;
                if (failure?.status === 403 && identity.profiles.size)
                    ctx.logger?.warn?.(`[llm-mask] HTTP 403: ${format403Hint({ message: failure.message, profile: [...identity.profiles].join(', ') })}`);
                return result;
            });
        });
}
export { name, SETTINGS_NAMESPACE, Config, apply, validateConfig };
export { fenceFetch, createGatewayMiddlewares } from './request-pipeline.js';
export { toolSchemaPatch } from './tool-schema.js';
export { requestSessionContext, sessionKeyOf, wrapSessionStream } from './session-context.js';
export { registerFetchMiddleware, ensureFetchPipeline, FETCH_PIPELINE_KEY } from './fetch-pipeline.js';
