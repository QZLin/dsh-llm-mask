import z from '@deepseek-ai/schemastery'
import { validateConfig, normalizeProfile } from './config.js'
import { registerFetchMiddleware } from './fetch-pipeline.js'
import { createGatewayMiddlewares } from './request-pipeline.js'
import { wrapSessionStream } from './session-context.js'
import { format403Hint } from './response-hints.js'

const name = 'llm-mask'
const SETTINGS_NAMESPACE = 'llm-mask'
const Config = z.object({
  gateways: z.transform(z.dict(z.object({
    origin: z.string(), profile: z.string(),
    compatibility: z.object({ requiredArray: z.boolean().default(false) }).default({}),
  })), gateways => { validateConfig({ gateways, profiles: {} }, { allowUnresolvedProfiles: true }); return gateways }).default({}).volatile(),
  profiles: z.transform(z.dict(z.object({
    preset: z.string(), codexCliVersion: z.string(), codexDesktopVersion: z.string(),
    claudeCliVersion: z.string(), anthropicBeta: z.string(), claudeSystemBlock: z.string(),
    opencodeVersion: z.string(), opencodeClient: z.string(), opencodeProject: z.string(),
    opencodeZenFree: z.boolean(), codexFallback: z.string(),
    headers: z.dict(z.string()).default({}), removeHeaders: z.array(z.string()).default([]),
    extraHeaders: z.dict(z.string()).default({}),
    urlRewrites: z.dict(z.union([z.string(), z.object({ path: z.string(), appendQuery: z.string() })])).default({}),
  })), profiles => { for (const value of Object.values(profiles)) normalizeProfile(value); return profiles }).default({}).volatile(),
})

function apply(ctx, config) {
  validateConfig(config)
  ctx.effect(() => {
    const disposers = createGatewayMiddlewares(() => config).map(registerFetchMiddleware)
    return () => { for (const dispose of disposers.reverse()) dispose() }
  })
  if (typeof ctx.on === 'function') ctx.on('llm/stream', function (options, next) {
    return wrapSessionStream(options, next, (result, identity) => {
      const chunk = result.done ? undefined : result.value
      const failure = chunk?.type === 'finish' && ['error', 'aborted'].includes(chunk.reason?.kind) ? chunk.reason.failure : undefined
      if (failure?.status === 403 && identity.profiles.size)
        ctx.logger?.warn?.(`[llm-mask] HTTP 403: ${format403Hint({ message: failure.message, profile: [...identity.profiles].join(', ') })}`)
      return result
    })
  })
}

export { name, SETTINGS_NAMESPACE, Config, apply, validateConfig }
export { fenceFetch, createGatewayMiddlewares } from './request-pipeline.js'
export { toolSchemaPatch } from './tool-schema.js'
export { requestSessionContext, sessionKeyOf, wrapSessionStream } from './session-context.js'
export { registerFetchMiddleware, ensureFetchPipeline, FETCH_PIPELINE_KEY } from './fetch-pipeline.js'
