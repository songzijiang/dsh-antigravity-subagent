/**
 * 人类可读的实时进度日志。
 *
 * 数据全部来自 agy 自己推送的 ACP `session/update` 通知与 shim 拦截到的权限请求——
 * 这些报文 shim 本来就会收到，这里只是把其中的文本、工具名、状态取出来写成一行行
 * 可读记录。不新增任何模型请求，不改变转发给 provider 的内容，agy 完全无感知。
 *
 * 写失败即静默停写：日志是旁路观察，出错绝不能让 shim 崩掉（shim 崩了整次运行就失败）。
 *
 * 落盘位置默认 $DSH_HOME/antigravity-live.log，见 settings.mjs 的 liveLogPath()。
 */

import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** 超过这个大小就滚动。 */
const MAX_BYTES = 2 * 1024 * 1024
/** 滚动后保留的尾部字节数。 */
const KEEP_BYTES = 1024 * 1024
/** 每写多少行检查一次文件大小（避免每条都 stat）。 */
const CHECK_EVERY = 40
/** 单行上限，防止超长命令把文件撑爆。 */
const LINE_LIMIT = 2000
/** 工具参数摘要上限：再长就只剩路径噪声，卡片一行放不下。 */
const ARG_LIMIT = 100
/** 权限行里的工具名上限。 */
const TOOL_NAME_LIMIT = 60

/**
 * 形如 `api_key=xxx`、`token: xxx` 的赋值。只打码「键 + 分隔符 + 值」，
 * 不碰普通句子里的 "token" 一词。
 */
const SECRET_RE =
  /\b(api[_-]?key|apikey|access[_-]?key|refresh[_-]?token|client[_-]?secret|private[_-]?key|token|secret|password|passwd|authorization|bearer|credential)\b(\s*[:=]\s*)([^\s"'\r\n]{4,})/gi

/**
 * 带引号的键值对（JSON 报文 / shell 赋值 / JSON 转义字符串）：
 * 例如 `"api_key": "sk-12345678"`、`api_key="sk-12345678"`、`\"token\":\"abcd1234\"`。
 */
const QUOTED_SECRET_RE =
  /(\\*["']?)\b(api[_-]?key|apikey|access[_-]?key|refresh[_-]?token|client[_-]?secret|private[_-]?key|token|secret|password|passwd|authorization|bearer|credential)\b\1(\s*[:=]\s*)(\\*["'])([^"'\r\n\\]{4,})\4/gi

/**
 * 空格分隔的令牌写法：`Authorization: Bearer sk-...`（键与值之间是空格，不是 `:`），
 * 以及 CLI 的 `--token xxx` / `--api-key xxx`。上面那条只认 `key:value`，这两种会漏。
 */
const SPACED_SECRET_RE = /\b(bearer|authorization)\s+([A-Za-z0-9._~+/=-]{8,})/gi
const FLAG_SECRET_RE = /(--?(?:api-?key|access-?key|token|secret|password|passwd)\s+)([^\s"'\r\n]{4,})/gi

function pad(value) {
  return String(value).padStart(2, '0')
}

function stamp() {
  const now = new Date()
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

/** 疑似凭据的值打码，键名保留，便于判断「这里确实有密钥」。供实时日志与 ACP 诊断日志共用。 */
export function sanitize(text) {
  return String(text)
    .replace(SPACED_SECRET_RE, (_match, key) => `${key} ****`)
    .replace(FLAG_SECRET_RE, (_match, flag) => `${flag}****`)
    .replace(QUOTED_SECRET_RE, (_match, q1, key, separator, q2) => `${q1}${key}${q1}${separator}${q2}****${q2}`)
    .replace(SECRET_RE, (_match, key, separator) => `${key}${separator}****`)
}

/** 折成单行：agy 的 thought 常带空行，逐行写会让日志变稀。 */
function oneLine(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

function clip(text, limit) {
  const value = String(text ?? '')
  return value.length > limit ? `${value.slice(0, limit)}…` : value
}

/** agy 给每条 PowerShell 命令都加的编码前缀，对判断「在干什么」没有价值。 */
const COMMAND_NOISE_RE = /^\s*\[Console\]::OutputEncoding\s*=\s*\[[^\]]*\]::UTF8\s*[;\r\n]*/i

/** 取参数里第一个非空字符串，作为这步在干什么的摘要。 */
function firstStringArg(args) {
  if (args === null || typeof args !== 'object') return ''
  for (const value of Object.values(args)) {
    if (typeof value !== 'string' || value.trim() === '') continue
    const cleaned = value.replace(COMMAND_NOISE_RE, '').trim()
    return clip(oneLine(cleaned === '' ? value : cleaned), ARG_LIMIT)
  }
  return ''
}

function inert() {
  const noop = () => {}
  return { event: noop, update: noop, permission: noop, isActive: () => false, path: () => '' }
}

/**
 * 建一个实时日志写入器。
 * @param {{ path?: string, enabled?: boolean }} options - path 为空或 enabled 为 false 时整体禁用。
 */
export function createLiveLog(options = {}) {
  const target = typeof options.path === 'string' && options.path.trim() !== '' ? options.path.trim() : ''
  if (target === '' || options.enabled === false) return inert()

  let active = true
  let writes = 0
  /** toolCallId → 上次写过的签名，用于压掉 ACP 的重复 tool_call_update。 */
  const seenTool = new Map()

  function rotate() {
    try {
      if (statSync(target).size <= MAX_BYTES) return
      const tail = readFileSync(target)
      writeFileSync(target, tail.subarray(tail.length - KEEP_BYTES))
    } catch {
      /* 文件还不存在 */
    }
  }

  function event(kind, text) {
    if (!active) return
    const body = clip(sanitize(oneLine(text)), LINE_LIMIT)
    if (body === '') return
    try {
      mkdirSync(dirname(target), { recursive: true })
      writes += 1
      if (writes === 1 || writes % CHECK_EVERY === 0) rotate()
      appendFileSync(target, `${stamp()} [${kind}] ${body}\n`, 'utf8')
    } catch {
      // 目录不可写、磁盘满、句柄被占——一律停写，不影响协议转发。
      active = false
    }
  }

  /** 处理一条 shim 收到的 JSON-RPC 报文；只认 `session/update`。 */
  function update(message) {
    if (!active || message === null || typeof message !== 'object') return
    if (message.method !== 'session/update') return
    const detail = message.params?.update
    if (detail === null || typeof detail !== 'object') return
    const text = detail.content?.type === 'text' ? detail.content.text : ''

    switch (detail.sessionUpdate) {
      case 'agent_thought_chunk':
        event('思考', text)
        return
      case 'agent_message_chunk':
        // 不记回复：最终答案会作为工具结果整段展示，这里再记一遍只会碎成一地。
        return
      case 'tool_call': {
        const name = typeof detail.name === 'string' && detail.name !== '' ? detail.name : 'tool'
        const arg = firstStringArg(detail.args)
        event('工具', arg === '' ? name : `${name}: ${arg}`)
        return
      }
      case 'tool_call_update': {
        const id = typeof detail.toolCallId === 'string' ? detail.toolCallId : ''
        const name = typeof detail.name === 'string' && detail.name !== '' ? detail.name : 'tool'
        const status = typeof detail.status === 'string' ? detail.status : ''
        // 参数已经在 [工具] 行出现过，状态行只报状态，否则每行都刷一整条命令。
        const line = status === '' ? name : `${name} → ${status}`
        const signature = `${name}|${status}`
        if (id !== '') {
          if (seenTool.get(id) === signature) return
          seenTool.set(id, signature)
          if (seenTool.size > 300) seenTool.clear()
        }
        event('状态', line)
        return
      }
      case 'usage_update': {
        const used = Number(detail.used)
        const size = Number(detail.size)
        if (!Number.isFinite(used)) return
        event('用量', Number.isFinite(size) && size > 0 ? `${used} / ${size}` : String(used))
        return
      }
      case 'plan': {
        const entries = Array.isArray(detail.entries) ? detail.entries : []
        const first = entries.find(
          (entry) =>
            entry !== null && typeof entry === 'object' && typeof entry.content === 'string' && entry.content.trim() !== '',
        )
        if (first !== undefined) event('计划', first.content)
        return
      }
      default:
        return
    }
  }

  /** 记录一次权限应答（shim 就地应答，agy 看不到人）。 */
  function permission(detail) {
    const raw = typeof detail?.tool === 'string' && detail.tool.trim() !== '' ? oneLine(detail.tool) : 'tool'
    const tool = clip(raw, TOOL_NAME_LIMIT)
    const policy = typeof detail?.policy === 'string' ? detail.policy : 'unknown'
    const decision = typeof detail?.decision === 'string' ? detail.decision : 'unknown'
    event('权限', `${tool} ${policy} → ${decision}`)
  }

  return { event, update, permission, isActive: () => active, path: () => target }
}

/**
 * 从事件行统一次运行：真实工具调用次数、最后一条用量、退出用时。
 *
 * delegate（跑完后写用量）与 ext_subagent_status（跑的过程中看进度）必须用同一套判据，
 * 否则同一个任务的"工具 18 次"会在完成卡片和进度快照里对不上。
 *
 * @param {string[]} events - readLiveTail 返回的行。
 */
export function summarizeEvents(events) {
  let toolCalls = 0
  let tokens = 0
  let seconds = 0
  for (const line of Array.isArray(events) ? events : []) {
    if (line.includes(' [工具] ') && !line.includes('[工具] update_steps')) toolCalls += 1
    const usage = /\[用量\] (\d+)\s*\//.exec(line)
    if (usage !== null) tokens = Number(usage[1])
    const ended = /\[退出\].*用时 (\d+)s/.exec(line)
    if (ended !== null) seconds = Number(ended[1])
  }
  return { toolCalls, tokens, seconds }
}

/**
 * 读日志尾部若干行，供 HTTP 接口或排障使用。
 *
 * 不传 offset 时读尾部 maxBytes 并返回文件末尾偏移；传 offset 时只读该偏移之后的增量，
 * 客户端凭返回值里的 offset 做下一次增量读取。文件被滚动重写、offset 越界或落后太多时
 * 回退到尾部读取，并在 reset 中标明，避免客户端把两段内容接错。
 *
 * `endOffset` 是只读上界（左闭右开），给「同一份日志里切出某一次运行」用：多个 shim
 * 并发追加同一文件时，按各自起点读到下一个运行的起点为止，否则会把别人的工具调用
 * 算到自己头上。不传时读到文件末尾（HTTP 增量接口的行为不变）。
 *
 * @param {string} path - 日志路径。
 * @param {number} limit - 最多返回多少行。
 * @param {{ maxBytes?: number, offset?: number, endOffset?: number }} options - 尾部读取上限、增量起点与只读上界。
 */
export function readLiveTail(path, limit = 200, options = {}) {
  const target = typeof path === 'string' ? path.trim() : ''
  if (target === '') return { events: [], truncated: false, offset: 0, reset: false }
  const lines = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 200
  const maxBytes =
    Number.isFinite(options.maxBytes) && options.maxBytes > 0 ? Math.floor(options.maxBytes) : 256 * 1024
  const requested = Number.isFinite(options.offset) ? Math.floor(options.offset) : -1
  const requestedEnd = Number.isFinite(options.endOffset) ? Math.floor(options.endOffset) : -1
  try {
    const size = statSync(target).size
    let start
    let dropFirst = false
    let reset = false
    if (requested >= 0 && requested <= size && size - requested <= maxBytes) {
      start = requested
    } else {
      // 没给起点，或起点已不可用（滚动重写 / 落后太多）：回退到尾部并标记 reset。
      reset = requested >= 0
      start = Math.max(0, size - maxBytes)
      dropFirst = start > 0
    }
    // 上界只在它落在本次读取区间内时生效；比起点还小或越过文件尾就忽略。
    const bounded = requestedEnd > start && requestedEnd <= size
    const end = bounded ? requestedEnd : size
    const length = end - start
    if (length <= 0) return { events: [], truncated: start > 0, offset: end, reset }
    const buffer = Buffer.alloc(length)
    const fd = openSync(target, 'r')
    try {
      readSync(fd, buffer, 0, length, start)
    } finally {
      closeSync(fd)
    }
    let text = buffer.toString('utf8')
    if (dropFirst) {
      // 从中间截断时丢掉第一条残缺的行。
      const newline = text.indexOf('\n')
      text = newline >= 0 ? text.slice(newline + 1) : ''
    }
    // 上界可能切在行中间：最后一条不完整的行不返回，等下一次读到完整内容。
    if (bounded && !text.endsWith('\n')) {
      const newline = text.lastIndexOf('\n')
      text = newline >= 0 ? text.slice(0, newline + 1) : ''
    }
    const all = text.split(/\r?\n/).filter((line) => line.trim() !== '')
    const events = all.slice(-lines)
    return { events, truncated: start > 0 || all.length > events.length, offset: end, reset }
  } catch {
    return { events: [], truncated: false, offset: 0, reset: false }
  }
}
