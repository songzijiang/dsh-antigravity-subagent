/**
 * 手动冒烟：用真实的 Claude Code / Codex / Antigravity CLI 调我们本地 MCP 的 ask_main_agent。
 * 用法：node tools/ask-cli-smoke.mjs [claude|codex|agy]
 * 会起一个临时 Hub + 本机 HTTP MCP 端点；父 agent 收到 inject 后自动回 SMOKE-ANSWER-42。
 * 仅供开发验证，不进 npm 包。
 */

import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const engine = process.argv[2] || 'claude'
const smokeHome = mkdtempSync(join(tmpdir(), 'dsh-ask-smoke-'))
process.env.DSH_HOME = smokeHome

const { createAskHub } = await import('../lib/ask-main.mjs')
const { agyExecutable } = await import('../lib/settings.mjs')
const { buildChildEnv, resolveClaudeCommand, resolveCodexCommand } = await import('../lib/engines.mjs')

const ANSWER = 'SMOKE-ANSWER-42'
let base = ''
const hub = createAskHub({ origin: () => base, timeoutMs: 5 * 60 * 1000 })
const server = createServer((req, res) => { void hub.handleHttp(req, res) })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
base = `http://127.0.0.1:${server.address().port}`

const sid = `sid-smoke-${engine}`
let asked = 0
let answers = 0
const parent = {
  session: { header: { id: sid } },
  steer(message) {
    const text = message?.content?.[0]?.text ?? ''
    const match = /questionId="([a-f0-9]+)"/.exec(text)
    console.log(`[hub] parent injected question (${match?.[1] ?? 'no id'}): ${text.slice(0, 140).replace(/\n/g, ' ')}`)
    if (match) {
      asked += 1
      try {
        hub.answer(match[1], ANSWER, sid)
        answers += 1
      } catch (error) {
        console.log('[hub] auto answer failed:', error.message)
      }
    }
  },
}
const started = hub.begin({
  sid,
  parent,
  engine: engine === 'agy' ? 'antigravity' : engine,
  engineLabel: engine === 'agy' ? 'Antigravity' : engine === 'claude' ? 'Claude Code' : 'Codex',
  title: 'ask-mcp-smoke',
  mode: 'async',
})
if (!started) {
  console.error('hub.begin failed')
  process.exit(1)
}
console.log('[hub] mcp url', started.url, 'config', started.configPath)

const PROMPT = process.env.ASK_SMOKE_PROMPT || [
  'Use the MCP tool named ask_main_agent (it may appear as mcp__dsh__ask_main_agent).',
  `Call it exactly once with question "What is the smoke-test answer?" and wait for its answer.`,
  `Then output the answer you received verbatim: only that answer, nothing else. Do not use other tools.`,
].join(' ')

function killTree(child) {
  try {
    if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    else child.kill('SIGKILL')
  } catch { /* ignore */ }
}

async function runJsonCli(label, resolved, extraArgs, extraEnv) {
  console.log(`[smoke] ${label} ${resolved.command} ${resolved.args.join(' ')} ${extraArgs.join(' ')}`)
  const child = spawn(resolved.command, [...resolved.args, ...extraArgs], {
    cwd: process.cwd(),
    env: buildChildEnv(resolved, extraEnv),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let out = ''
  let err = ''
  const seen = new Set()
  const timer = setTimeout(() => {
    console.log(`[smoke] TIMEOUT after 180s; killing ${label}`)
    killTree(child)
  }, 180000)
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    out += chunk
    for (const line of chunk.split(/\r?\n/)) {
      if (!line.trim().startsWith('{')) continue
      try {
        const event = JSON.parse(line)
        const type = event.type ?? event.method ?? '?'
        if (!seen.has(type)) {
          seen.add(type)
          console.log(`[${label} event] ${type}`)
          if (type === 'system' || type === 'thread.started' || type === 'turn.started') {
            console.log('   ', JSON.stringify(event).slice(0, 500))
          }
        }
        if (type === 'item.completed' && event.item?.type === 'mcp_tool_call') {
          console.log('[codex mcp_tool_call]', JSON.stringify(event.item).slice(0, 400))
        }
        if (type === 'result') {
          console.log('[claude result]', JSON.stringify(event).slice(0, 600))
        }
      } catch { /* 非 JSON 行/半行 */ }
    }
  })
  child.stderr.on('data', (chunk) => { err += chunk })
  child.stdin.on('error', () => {})
  child.stdin.end(PROMPT)
  const exit = await new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal })))
  clearTimeout(timer)
  console.log(`[smoke] ${label} exit`, exit, 'stdout bytes', out.length)
  if (err.trim()) console.log(`[${label} stderr]`, err.trim().slice(-1200))
  const combined = `${out}\n${err}`
  console.log(`[smoke] ${label}: asked=${asked} answers=${answers} sawAnswer=${combined.includes(ANSWER)} sawTool=${/ask_main_agent/.test(combined)}`)
  console.log(`[smoke] ${label} RESULT:`, asked > 0 && combined.includes(ANSWER) ? 'PASS' : 'FAIL')
  return exit.code === 0 && asked > 0 && combined.includes(ANSWER)
}

async function runAgy() {
  console.log('[smoke] agy acp direct harness')
  const child = spawn(agyExecutable(), ['acp'], {
    cwd: process.cwd(),
    env: { ...process.env },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let raw = Buffer.alloc(0)
  let err = ''
  let seq = 0
  const pending = new Map()
  let sessionId = ''
  let output = ''
  const timer = setTimeout(() => {
    console.log('[smoke] agy TIMEOUT after 180s; killing')
    killTree(child)
  }, 180000)
  const send = (message) => {
    const body = Buffer.from(JSON.stringify(message), 'utf8')
    child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`)
    child.stdin.write(body)
  }
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    send({ jsonrpc: '2.0', id, method, params })
    console.log('[agy ->]', method, JSON.stringify(params).slice(0, 260))
  })
  const onMessage = (message) => {
    if (message.id !== undefined && (message.result !== undefined || message.error !== undefined) && pending.has(message.id)) {
      const p = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) p.reject(new Error(JSON.stringify(message.error)))
      else p.resolve(message.result)
      console.log('[agy <-] response', message.id, JSON.stringify(message.result ?? message.error).slice(0, 260))
      return
    }
    if (message.method === 'session/request_permission') {
      const options = message.params?.options ?? []
      console.log('[agy permission request]', JSON.stringify(message.params).slice(0, 800))
      const picked = options.find((o) => o?.kind === 'allow_once' || o?.kind === 'allow_always')
      const result = picked
        ? { outcome: { outcome: 'selected', optionId: picked.optionId } }
        : { outcome: { outcome: 'cancelled' } }
      send({ jsonrpc: '2.0', id: message.id, result })
      return
    }
    if (message.method === 'session/update') {
      const update = message.params?.update ?? {}
      const kind = update.sessionUpdate ?? update.type ?? '?'
      if (kind === 'agent_message_chunk' || kind === 'agent_message') {
        const content = update.content
        const text = typeof content === 'string' ? content : content?.text ?? ''
        output += text
      }
      if (!seenAgy.has(kind)) {
        seenAgy.add(kind)
        console.log('[agy update]', kind, JSON.stringify(update).slice(0, 320))
      }
      return
    }
    if (message.id !== undefined) {
      console.log('[agy unknown request]', JSON.stringify(message).slice(0, 300))
      send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'not supported by smoke client' } })
    }
  }
  const seenAgy = new Set()
  child.stdout.on('data', (chunk) => {
    raw = Buffer.concat([raw, chunk])
    for (;;) {
      const head = raw.indexOf('\r\n\r\n')
      if (head < 0) return
      const header = raw.subarray(0, head).toString('ascii')
      const match = /content-length:\s*(\d+)/i.exec(header)
      if (!match) { raw = raw.subarray(head + 4); continue }
      const length = Number(match[1])
      const start = head + 4
      if (raw.length < start + length) return
      const body = raw.subarray(start, start + length).toString('utf8')
      raw = raw.subarray(start + length)
      try { onMessage(JSON.parse(body)) } catch (error) { console.log('[agy parse err]', error.message) }
    }
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => { err += chunk })
  child.stdin.on('error', () => {})
  let ok = false
  try {
    await request('initialize', { protocolVersion: 1, clientCapabilities: {} })
    const session = await request('session/new', {
      cwd: process.cwd(),
      mcpServers: [{
        type: 'http',
        name: 'dsh',
        url: started.url,
        headers: [{ name: 'Authorization', value: `Bearer ${started.token}` }],
      }],
    })
    sessionId = session.sessionId
    console.log('[agy] session', sessionId)
    const result = await request('session/prompt', { sessionId, prompt: [{ type: 'text', text: PROMPT }] })
    console.log('[agy prompt result]', JSON.stringify(result))
    const combined = `${output}\n${err}`
    console.log(`[smoke] agy: asked=${asked} answers=${answers} sawAnswer=${combined.includes(ANSWER)} sawTool=${/ask_main_agent/.test(combined)}`)
    console.log('[smoke] agy RESULT:', asked > 0 && combined.includes(ANSWER) ? 'PASS' : 'FAIL')
    ok = asked > 0 && combined.includes(ANSWER)
  } catch (error) {
    console.log('[smoke] agy ERROR:', error.message)
    console.log('[agy stderr tail]', err.trim().slice(-1500))
  } finally {
    clearTimeout(timer)
    killTree(child)
  }
  return ok
}

let ok = false
try {
  if (engine === 'claude') {
    const resolved = resolveClaudeCommand()
    if (!resolved) throw new Error('claude not found')
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-prompts', 'none', '--permission-mode', 'dontAsk']
    args.push('--mcp-config', started.configPath, '--allowedTools', 'mcp__dsh__ask_main_agent')
    ok = await runJsonCli('claude', resolved, args, { CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: '0' })
  } else if (engine === 'codex') {
    const resolved = resolveCodexCommand()
    if (!resolved) throw new Error('codex not found')
    const tokenEnv = 'DSH_MULTI_SUBAGENT_ASK_TOKEN'
    const args = [
      'exec', '--json', '--skip-git-repo-check', '-s', 'read-only', '-c', 'approval_policy="never"',
      '-c', `mcp_servers.dsh.url=${JSON.stringify(started.url)}`,
      '-c', `mcp_servers.dsh.bearer_token_env_var="${tokenEnv}"`,
      '-c', 'mcp_servers.dsh.tool_timeout_sec=3600',
      '-c', 'mcp_servers.dsh.default_tools_approval_mode="approve"',
      '-',
    ]
    ok = await runJsonCli('codex', resolved, args, { [tokenEnv]: started.token })
  } else if (engine === 'agy') {
    ok = await runAgy()
  } else {
    throw new Error(`unknown engine ${engine}`)
  }
} catch (error) {
  console.error('[smoke] fatal', error)
} finally {
  hub.dispose()
  await new Promise((resolve) => server.close(resolve))
}
console.log(ok ? 'SMOKE PASS' : 'SMOKE FAIL')
process.exit(ok ? 0 : 1)
