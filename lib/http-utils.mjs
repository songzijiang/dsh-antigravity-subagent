/**
 * 宿主 HTTP 底座：环回校验、JSON 读写、webServer 延迟挂载。
 *
 * 与 dsh-feature-extensions/lib/http-utils.mjs 同一套做法，只保留本插件用到的部分。
 */

import { messageOf } from './settings.mjs'

const NOOP = () => {}
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export { messageOf }

function isLoopback(req) {
  const raw = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress
  if (typeof raw !== 'string' || raw.trim() === '') return false
  const addr = raw.trim().toLowerCase()
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
}

function isLoopbackHostHeader(hostHeader) {
  if (typeof hostHeader !== 'string' || hostHeader.trim() === '') return false
  try {
    const parsed = new URL(`http://${hostHeader.trim()}`)
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

function isLoopbackUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

/** Origin/Referer 的 host:port 必须与请求的 Host 头一致，避免同机其他本地端口的页面调用本接口。 */
function matchesRequestHost(rawUrl, hostHeader) {
  if (typeof hostHeader !== 'string' || hostHeader.trim() === '') return false
  try {
    const source = new URL(rawUrl)
    const target = new URL(`${source.protocol}//${hostHeader.trim()}`)
    if (!LOOPBACK_HOSTS.has(target.hostname.toLowerCase())) return false
    return source.host.toLowerCase() === target.host.toLowerCase()
  } catch {
    return false
  }
}

export function verifyLocalRequest(req, options = {}) {
  if (!isLoopback(req)) return { ok: false, status: 403, error: 'forbidden-non-loopback' }
  const headers = req?.headers ?? {}
  const method = String(req?.method ?? 'GET').toUpperCase()
  const isWrite = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'

  if (!isLoopbackHostHeader(headers.host)) {
    return { ok: false, status: 403, error: 'forbidden-host' }
  }

  const site = typeof headers['sec-fetch-site'] === 'string' ? headers['sec-fetch-site'].toLowerCase() : ''
  if (site !== '' && site !== 'same-origin' && site !== 'none') {
    return { ok: false, status: 403, error: 'forbidden-cross-site' }
  }

  const origin = typeof headers.origin === 'string' ? headers.origin.trim() : ''
  if (origin !== '' && origin !== 'null') {
    if (!isLoopbackUrl(origin) || !matchesRequestHost(origin, headers.host)) {
      return { ok: false, status: 403, error: 'forbidden-origin' }
    }
  }
  // 写请求拒绝 Origin: null（沙箱 iframe / 本地文件发起），与 dsh-feature-extensions 对齐。
  if (origin === 'null' && isWrite) {
    return { ok: false, status: 403, error: 'forbidden-null-origin' }
  }

  const referer = typeof headers.referer === 'string' ? headers.referer.trim() : ''
  if (referer !== '' && (!isLoopbackUrl(referer) || !matchesRequestHost(referer, headers.host))) {
    return { ok: false, status: 403, error: 'forbidden-referer' }
  }

  if ((method === 'POST' || method === 'PUT' || method === 'PATCH') && options.requireJson === true) {
    const type = typeof headers['content-type'] === 'string' ? headers['content-type'].toLowerCase() : ''
    if (!type.includes('application/json')) return { ok: false, status: 415, error: 'unsupported-content-type' }
  }

  return { ok: true }
}

export function sendJson(res, status, value, options = {}) {
  const destroyReq = () => {
    try {
      options?.req?.destroy?.()
    } catch {
      /* ignore */
    }
  }
  try {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    const payload = JSON.stringify(value)
    if (options?.close === true) {
      res.setHeader('connection', 'close')
      if (typeof res.once === 'function') {
        res.once('finish', destroyReq)
        res.end(payload)
      } else {
        res.end(payload)
        destroyReq()
      }
      return
    }
    res.end(payload)
  } catch {
    try {
      res.statusCode = 500
      res.end('{"ok":false}')
    } catch {
      /* 连接已断 */
    }
    if (options?.close === true) destroyReq()
  }
}

export function readJsonBody(req, limit = 64 * 1024, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    let settled = false
    let size = 0
    const chunks = []
    const detach = () => {
      const off = typeof req.off === 'function' ? req.off.bind(req) : req.removeListener?.bind(req)
      if (typeof off !== 'function') return
      off('data', onData)
      off('end', onEnd)
      off('error', onError)
      off('close', onClose)
    }
    const done = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      detach()
      resolve(result)
    }
    const timer = setTimeout(() => {
      try {
        req.pause?.()
      } catch {
        /* ignore */
      }
      // 先交回调用方发 400 响应，写完后再毁流，避免客户端直接收到 ECONNRESET。
      done({ error: 'read-timeout', shouldDestroy: true })
    }, timeoutMs)
    if (typeof timer.unref === 'function') timer.unref()

    const onData = (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > limit) {
        try {
          req.pause?.()
        } catch {
          /* ignore */
        }
        done({ error: 'body-too-large', shouldDestroy: true })
        return
      }
      chunks.push(chunk)
    }
    const onEnd = () => {
      if (settled) return
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim() === '') {
        done({ value: {} })
        return
      }
      try {
        const value = JSON.parse(text)
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          done({ error: 'not-an-object' })
          return
        }
        done({ value })
      } catch {
        done({ error: 'bad-json' })
      }
    }
    const onError = () => done({ error: 'read-failed' })
    const onClose = () => {
      if (req.complete !== true) done({ error: 'read-aborted' })
    }

    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
    req.on('close', onClose)
  })
}

export function mountWebServerRoutes(ctx, routes, options = {}) {
  const { log, maxAttempts = 60, intervalMs = 300 } = options
  let disposed = false
  let mounted = false
  const disposers = []

  const resolveWebServer = (injected) => {
    if (injected && typeof injected === 'object') {
      const nested = injected.webServer
      if (nested && typeof nested.register === 'function') return nested
    }
    try {
      const got = ctx?.get?.('webServer', false)
      if (got && typeof got.register === 'function') return got
    } catch {
      /* 服务未就绪 */
    }
    return undefined
  }

  const tryMount = (injected) => {
    if (disposed || mounted) return
    const webServer = resolveWebServer(injected)
    if (webServer === undefined) return
    let registered = 0
    for (const route of routes) {
      try {
        const dispose = webServer.register(route)
        if (typeof dispose === 'function') disposers.push(dispose)
        registered += 1
      } catch (error) {
        log?.warn?.(`注册 ${route.path} 失败：${messageOf(error)}`)
      }
    }
    if (registered > 0 || routes.length === 0) mounted = true
  }

  tryMount(undefined)
  if (!mounted) {
    try {
      const handle = ctx?.inject?.(['webServer'], (injected) => tryMount(injected))
      if (typeof handle === 'function') disposers.push(handle)
      else if (typeof handle?.dispose === 'function') disposers.push(() => handle.dispose())
    } catch (error) {
      log?.warn?.(`等待 webServer 失败：${messageOf(error)}`)
    }
  }

  let attempts = 0
  const timer = mounted
    ? null
    : setInterval(() => {
        attempts += 1
        if (disposed || mounted) {
          clearInterval(timer)
          return
        }
        tryMount(undefined)
        if (attempts >= maxAttempts) clearInterval(timer)
      }, intervalMs)
  if (timer !== null && typeof timer.unref === 'function') timer.unref()

  return () => {
    if (disposed) return
    disposed = true
    if (timer !== null) clearInterval(timer)
    while (disposers.length > 0) {
      const dispose = disposers.pop() ?? NOOP
      try {
        dispose()
      } catch {
        /* ignore */
      }
    }
  }
}
