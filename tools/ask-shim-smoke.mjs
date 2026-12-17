/**
 * 手动冒烟（真正经过插件的 shim）：
 * node tools/ask-shim-smoke.mjs [antigravity|codex|claude]
 *
 * 用 ACP NDJSON 驱动 lib/shim.mjs 或 lib/shim-cli.mjs，由 shim 调真实 CLI；
 * 临时 Hub 提供本地 MCP 端点，父 agent 自动回 SMOKE-ANSWER-42。
 * 同时验证：override 里只写 ask 三字段、shim 注入、默认 reject 权限下 ask 工具仍可用。
 * 仅供开发验证，不进 npm 包。
 */

import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))
const engineArg = process.argv[2] || 'antigravity'
const engine = engineArg === 'codex' || engineArg === 'claude' ? engineArg : 'antigravity'
const smokeHome = process.env.ASK_SHIM_SMOKE_HOME || mkdtempSync(join(tmpdir(), 'dsh-ask-shim-smoke-'))
mkdirSync(smokeHome, { recursive: true })
process.env.DSH_HOME = smokeHome

const { createAskHub } = await import('../lib/ask-main.mjs')
const { clearSessionOverride, loadSettings, saveSettings, writeSessionOverride } = await import('../lib/settings.mjs')

const ANSWER = 'SMOKE-ANSWER-42'
const PROMPT = process.env.ASK_SMOKE_PROMPT || [
  'Use the MCP tool named ask_main_agent (it may appear as mcp__dsh__ask_main_agent).',
  'Call it exactly once with question "What is the smoke-test answer?" and wait for its answer.',
  'Then output the answer you received verbatim: only that answer, nothing else. Do not use other tools.',
].join(' ')

saveSettings({
  ...loadSettings(),
  enabled: true,
  engine,
  permission: 'reject',
  promptPreset: 'passive',
  customPrompt: '',
})

let base = ''
const hub = createAskHub({ origin: () => base, timeoutMs: 5 * 60 * 1000 })
const server = createServer((req, res) => { void hub.handleHttp(req, res) })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
base = `http://127.0.0.1:${server.address().port}`

const sid = `sid-shim-smoke-${engine}`
let asked = 0
let answers = 0
const parent = {
  session: { header: { id: sid } },
  steer(message) {
    const text = message?.content?.[0]?.text ?? ''
    const match = /questionId="([a-f0-9]+)"/.exec(text)
    console.log(`[hub] injected question (${match?.[1] ?? 'no id'}): ${text.slice(0, 130).replace(/\n/g, ' ')}`)
    if (match) {
      asked += 1
      try {
        hub.answer(match[1], ANSWER, sid)
        answers += 1
      } catch (error) {
        console.log('[hub] auto answer error:', error.message)
      }
    }
  },
}
const started = hub.begin({ sid, parent, engine, engineLabel: engine === 'antigravity' ? 'Antigravity' : engine === 'claude' ? 'Claude Code' : 'Codex', title: 'shim-smoke', mode: 'async' })
if (!started) {
  console.error('hub.begin failed')
  process.exit(1)
}

writeSessionOverride({
  enabled: true,
  engine,
  permission: 'reject',
  model: 'follow',
  effort: 'follow',
  sid,
  resume: true,
  runTag: 'abc123def456',
  askUrl: started.url,
  askToken: started.token,
  askId: started.id,
})

const shim = engine === 'antigravity'
  ? { file: join(repo, 'lib', 'shim.mjs'), args: [] }
  : { file: join(repo, 'lib', 'shim-cli.mjs'), args: [engine] }

console.log(`[shim-smoke] ${engine}: node ${shim.file} ${shim.args.join(' ')} (DSH_HOME=${smokeHome})`)
const child = spawn(process.execPath, [shim.file, ...shim.args], {
  cwd: repo,
  env: { ...process.env, DSH_HOME: smokeHome },
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
})

let outBuf = ''
let errText = ''
let outputText = ''
const seenNotifications = new Set()
const pending = new Map()
let seq = 0
const timer = setTimeout(() => {
  console.log('[shim-smoke] TIMEOUT 180s; killing')
  killTree(child)
}, 180000)

function killTree(proc) {
  try {
    if (process.platform === 'win32' && proc.pid) spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    else proc.kill('SIGKILL')
  } catch { /* ignore */ }
}

function send(message) {
  child.stdin.write(`${JSON.stringify(message)}\n`)
}

function request(method, params) {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    send({ jsonrpc: '2.0', id, method, params })
  })
}

function onMessage(message) {
  if (message === null || typeof message !== 'object') return
  if (message.id !== undefined && pending.has(message.id) && (message.result !== undefined || message.error !== undefined)) {
    const p = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) p.reject(new Error(JSON.stringify(message.error)))
    else p.resolve(message.result)
    return
  }
  if (message.method === 'session/update') {
    const update = message.params?.update ?? {}
    const kind = update.sessionUpdate ?? ''
    if (!seenNotifications.has(kind)) {
      seenNotifications.add(kind)
      console.log('[shim-smoke] update:', kind, JSON.stringify(update).slice(0, 260))
    }
    if (kind === 'agent_message_chunk') {
      const content = update.content
      const text = typeof content === 'string' ? content : content?.text ?? ''
      if (text) outputText += text
    }
    return
  }
  if (message.id !== undefined && message.method !== undefined) {
    console.log('[shim-smoke] unexpected server request:', message.method, JSON.stringify(message.params).slice(0, 400))
    send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'not supported by smoke client' } })
    return
  }
  if (!seenNotifications.has(`method:${message.method}`)) {
    seenNotifications.add(`method:${message.method}`)
    console.log('[shim-smoke] notification:', message.method, JSON.stringify(message.params ?? {}).slice(0, 200))
  }
}

child.stdout.setEncoding('utf8')
child.stdout.on('data', (chunk) => {
  outBuf += chunk
  for (;;) {
    const nl = outBuf.indexOf('\n')
    if (nl < 0) break
    const line = outBuf.slice(0, nl).trim()
    outBuf = outBuf.slice(nl + 1)
    if (!line) continue
    try { onMessage(JSON.parse(line)) } catch (error) { console.log('[shim-smoke] parse error:', error.message, line.slice(0, 200)) }
  }
})
child.stderr.setEncoding('utf8')
child.stderr.on('data', (chunk) => { errText += chunk })
child.stdin.on('error', () => {})
child.on('error', (error) => console.log('[shim-smoke] child error:', error.message))

let ok = false
try {
  await request('initialize', { protocolVersion: 1, clientCapabilities: {} })
  const session = await request('session/new', { cwd: repo, mcpServers: [] })
  console.log('[shim-smoke] session:', JSON.stringify(session).slice(0, 200))
  try { clearSessionOverride() } catch { /* ignore */ }
  const promptResult = await request('session/prompt', {
    sessionId: session.sessionId,
    prompt: [{ type: 'text', text: PROMPT }],
  })
  console.log('[shim-smoke] prompt result:', JSON.stringify(promptResult).slice(0, 400))
  const combined = `${outputText}\n${errText}`
  console.log(`[shim-smoke] asked=${asked} answered=${answers} outputHasAnswer=${combined.includes(ANSWER)}`)
  console.log('[shim-smoke] output text:', JSON.stringify(outputText.slice(-500)))
  ok = asked > 0 && answers > 0 && combined.includes(ANSWER)
} catch (error) {
  console.log('[shim-smoke] ERROR:', error.message)
} finally {
  clearTimeout(timer)
  try { clearSessionOverride() } catch { /* ignore */ }
  if (errText.trim()) console.log('[shim stderr tail]', errText.trim().slice(-1200))
  killTree(child)
  hub.dispose()
  await new Promise((resolve) => server.close(resolve))
}
console.log(ok ? `SHIM SMOKE PASS (${engine})` : `SHIM SMOKE FAIL (${engine})`)
process.exit(ok ? 0 : 1)
