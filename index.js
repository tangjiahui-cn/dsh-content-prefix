/** Host half: authoritative storage, authenticated state routes, and pre-step injection. */

import { createApiHandler, MUTATE_PATH, STATE_PATH } from './lib/api.js'
import {
  contentPrefixDomainSpec,
  createContentHost,
  createPreStepHandler,
  isBlankOrdinarySession,
} from './lib/host.js'

export const inject = ['storageDomain']

export async function apply(ctx) {
  const domain = await ctx.storageDomain.open(contentPrefixDomainSpec)
  ctx.effect(() => () => domain.close(), 'content-prefix: storage domain')

  const host = createContentHost({
    domain,
    getWorkspaceRegistry: () => ctx.get('workspaceRegistry'),
  })
  const warn = (message, error) => ctx.logger?.warn?.(message, error)

  function metadataFor(session) {
    const query = ctx.get('sessionQuery')
    if (typeof query?.getListMetadata === 'function') return query.getListMetadata(session)
    if (typeof session?.snapshotEvents === 'function') {
      return { blank: !session.snapshotEvents().some(event => event?.type === 'turn/start') }
    }
    return undefined
  }

  function trackBlankSession(session) {
    try {
      if (isBlankOrdinarySession(session, metadataFor(session))) host.trackBlankSession(session.id)
    } catch (error) {
      warn('content-prefix: could not inspect a blank session for default selection', error)
    }
  }

  ctx.on('session/created', trackBlankSession)
  ctx.inject(['sessions'], scoped => {
    try {
      for (const session of scoped.sessions.list()) {
        if (isBlankOrdinarySession(session, metadataFor(session))) host.trackBlankSession(session.id)
      }
    } catch (error) {
      warn('content-prefix: could not scan blank sessions for default selection', error)
    }
  })

  ctx.on(
    'agent/pre-step',
    createPreStepHandler(host, {
      warn,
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
