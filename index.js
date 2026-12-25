/** Host half: authoritative storage, authenticated state routes, and pre-step injection. */

import { createApiHandler, MUTATE_PATH, STATE_PATH } from './lib/api.js'
import {
  contentPrefixDomainSpec,
  createContentHost,
  createPreStepHandler,
} from './lib/host.js'

export const inject = ['storageDomain']

export async function apply(ctx) {
  const domain = await ctx.storageDomain.open(contentPrefixDomainSpec)
  ctx.effect(() => () => domain.close(), 'content-prefix: storage domain')

  const host = createContentHost({
    domain,
    getWorkspaceRegistry: () => ctx.get('workspaceRegistry'),
  })

  ctx.on(
    'agent/pre-step',
    createPreStepHandler(host, {
      warn: (message, error) => ctx.logger?.warn?.(message, error),
    }),
  )

  const handler = createApiHandler(host)
  ctx.inject(['webServer'], webCtx => {
    if (typeof webCtx.webServer?.register !== 'function') return
    const disposeState = webCtx.webServer.register({
      kind: 'exact',
      path: STATE_PATH,
      handler,
      auth: 'required',
    })
    const disposeMutate = webCtx.webServer.register({
      kind: 'exact',
      path: MUTATE_PATH,
      handler,
      auth: 'required',
    })
    webCtx.effect(() => () => {
      disposeMutate()
      disposeState()
    }, 'content-prefix: state routes')
  })
}
