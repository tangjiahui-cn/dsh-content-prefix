/** Authenticated same-origin JSON routes consumed by the plugin's Client half. */

export const STATE_PATH = '/plugins/dsh-content-prefix/state'
export const MUTATE_PATH = '/plugins/dsh-content-prefix/mutate'
const BODY_LIMIT = 1024 * 1024

function sendJson(response, status, body) {
  response.statusCode = status
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.setHeader('cache-control', 'no-store')
  response.setHeader('x-content-type-options', 'nosniff')
  response.end(JSON.stringify(body))
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', chunk => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        reject(Object.assign(new Error('Request body is too large.'), { status: 413 }))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (size > BODY_LIMIT) return
      try {
        const raw = Buffer.concat(chunks).toString('utf8')
        resolve(raw === '' ? {} : JSON.parse(raw))
      } catch {
        reject(Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }))
      }
    })
    request.on('error', reject)
  })
}

function failure(error) {
  const code = typeof error?.code === 'string' ? error.code : 'internal-error'
  return {
    code,
    message: typeof error?.message === 'string' ? error.message : '对话前缀操作失败。',
  }
}

/**
 * @param {ReturnType<import('./host.js').createContentHost>} host
 * @returns {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>}
 */
export function createApiHandler(host) {
  return async function contentPrefixApi(request, response) {
    let url
    try {
      url = new URL(request.url ?? '/', 'http://content-prefix.local')
    } catch {
      sendJson(response, 400, { ok: false, error: failure(new Error('Invalid request URL.')) })
      return
    }
    const sessionId = url.searchParams.get('sessionId') || undefined
    if (url.pathname === STATE_PATH) {
      if (request.method !== 'GET') {
        response.setHeader('allow', 'GET')
        sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Method not allowed.' } })
        return
      }
      try {
        sendJson(response, 200, { ok: true, value: host.snapshot(sessionId) })
      } catch (error) {
        sendJson(response, 500, { ok: false, error: failure(error) })
      }
      return
    }
    if (url.pathname === MUTATE_PATH) {
      if (request.method !== 'POST') {
        response.setHeader('allow', 'POST')
        sendJson(response, 405, { ok: false, error: { code: 'method-not-allowed', message: 'Method not allowed.' } })
        return
      }
      try {
        const operation = await readJson(request)
        if (sessionId !== undefined) operation.sessionId = sessionId
        const value = await host.applyOperation(operation)
        sendJson(response, 200, { ok: true, value })
      } catch (error) {
        const status = typeof error?.status === 'number'
          ? error.status
          : error?.code === 'preset-not-found'
            ? 404
            : error?.code === 'invalid-request'
              || error?.code === 'label-type'
              || error?.code === 'value-type'
              || error?.code === 'reserved-marker'
              ? 400
              : 500
        sendJson(response, status, { ok: false, error: failure(error) })
      }
      return
    }
    sendJson(response, 404, { ok: false, error: { code: 'not-found', message: 'Route not found.' } })
  }
}
