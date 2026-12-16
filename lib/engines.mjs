/**
 * 外部子代理引擎元数据与 CLI 入口解析（宿主 / shim 共用）。
 * Antigravity 保留既有 provider 名 `antigravity`；Codex / Claude Code 各用独立 ACP provider。
 */

import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { delimiter, dirname, join } from 'node:path'

import { ENGINE_EFFORT_OPTIONS, isValidEngine } from './settings.mjs'

export const ENGINES = Object.freeze([
  {
    id: 'antigravity',
    label: 'AGY',
    title: 'Antigravity',
    short: 'agy',
    description: 'Antigravity CLI（agy）',
  },
  { id: 'codex', label: 'Codex', title: 'Codex', short: 'codex', description: 'OpenAI Codex CLI' },
  {
    id: 'claude',
    label: 'Claude',
    title: 'Claude Code',
    short: 'claude',
    description: 'Claude Code CLI',
  },
])

export function engineMeta(engine) {
  const id = isValidEngine(engine) ? engine : 'antigravity'
  return ENGINES.find((item) => item.id === id) ?? ENGINES[0]
}

export function engineTitle(engine) {
  return engineMeta(engine).title
}

export function engineShort(engine) {
  return engineMeta(engine).short
}

/** DSH 子代理 provider 名：agy 沿用旧名，codex/claude 用独立 provider。 */
export function providerForEngine(engine) {
  if (engine === 'codex') return 'antigravity-codex'
  if (engine === 'claude') return 'antigravity-claude'
  return 'antigravity'
}

/** 给前端的引擎元数据（含各引擎可选的思考强度）。 */
export function engineInfo() {
  return ENGINES.map((item) => ({
    ...item,
    effortOptions: (ENGINE_EFFORT_OPTIONS[item.id] ?? ['follow']).map((value) => ({
      value,
      label:
        value === 'follow'
          ? '跟随引擎默认'
          : { minimal: '极低 (minimal)', low: '低 (low)', medium: '中 (medium)', high: '高 (high)', xhigh: '极高 (xhigh)', max: '最高 (max)' }[value] ??
            value,
    })),
  }))
}

/** 当前引擎在设置里的模型 / 强度字段。 */
export function modelFieldForEngine(engine) {
  if (engine === 'codex') return 'codexModel'
  if (engine === 'claude') return 'claudeModel'
  return 'model'
}

export function effortFieldForEngine(engine) {
  if (engine === 'codex') return 'codexEffort'
  if (engine === 'claude') return 'claudeEffort'
  return ''
}

export function engineModelOf(settings, engine) {
  const id = isValidEngine(engine) ? engine : 'antigravity'
  const field = modelFieldForEngine(id)
  const raw = settings && typeof settings[field] === 'string' ? settings[field].trim() : ''
  return raw === '' ? 'follow' : raw
}

export function engineEffortOf(settings, engine) {
  if (engine === 'codex') return settings?.codexEffort === 'follow' ? 'follow' : settings?.codexEffort || 'follow'
  if (engine === 'claude') return settings?.claudeEffort === 'follow' ? 'follow' : settings?.claudeEffort || 'follow'
  return 'follow'
}

function pathDirs() {
  return String(process.env.PATH ?? process.env.Path ?? '')
    .split(delimiter)
    .map((dir) => dir.trim())
    .filter((dir) => dir !== '')
}

function asScript(path) {
  if (/\.(?:cjs|mjs|js)$/i.test(path)) return { command: process.execPath, args: [path], display: path }
  return { command: path, args: [], display: path }
}

/**
 * Codex 原生二进制的平台包与 target triple（与 @openai/codex/bin/codex.js 的映射一致）。
 * 平台包缺失时由 codex.js 启动器兜底（它只负责找原生二进制再 spawn）。
 */
export const CODEX_PLATFORM_TARGETS = Object.freeze({
  'win32-x64': { packageName: '@openai/codex-win32-x64', triple: 'x86_64-pc-windows-msvc', executable: 'codex.exe' },
  'win32-arm64': { packageName: '@openai/codex-win32-arm64', triple: 'aarch64-pc-windows-msvc', executable: 'codex.exe' },
  'linux-x64': { packageName: '@openai/codex-linux-x64', triple: 'x86_64-unknown-linux-musl', executable: 'codex' },
  'linux-arm64': { packageName: '@openai/codex-linux-arm64', triple: 'aarch64-unknown-linux-musl', executable: 'codex' },
  'darwin-x64': { packageName: '@openai/codex-darwin-x64', triple: 'x86_64-apple-darwin', executable: 'codex' },
  'darwin-arm64': { packageName: '@openai/codex-darwin-arm64', triple: 'aarch64-apple-darwin', executable: 'codex' },
})

/**
 * codex.js 用 spawn(binary, args, { stdio: 'inherit' }) 起原生 codex.exe 且不传 windowsHide，
 * 从 GUI 宿主里执行时内层 CUI 子进程会新建控制台窗口（选 Codex/查模型时闪黑窗）。
 * 所以优先定位原生二进制由我们自己 spawn（外层 windowsHide 才覆盖得到），找不到再回退 codex.js。
 */
function nativeCodexBinary(jsPath) {
  const target = CODEX_PLATFORM_TARGETS[`${process.platform}-${process.arch}`]
  if (target === undefined) return null
  const packageRoot = dirname(dirname(jsPath))
  const nodeModulesRoot = dirname(dirname(packageRoot))
  const candidates = []
  try {
    const manifest = createRequire(jsPath).resolve(`${target.packageName}/package.json`)
    candidates.push(join(dirname(manifest), 'vendor', target.triple, 'bin', target.executable))
  } catch {
    /* 平台包可能被提升或与启动器并列，下面再找 */
  }
  candidates.push(join(packageRoot, 'node_modules', target.packageName, 'vendor', target.triple, 'bin', target.executable))
  candidates.push(join(nodeModulesRoot, target.packageName, 'vendor', target.triple, 'bin', target.executable))
  candidates.push(join(packageRoot, 'vendor', target.triple, 'bin', target.executable))
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

/**
 * 解析本机 Codex CLI 入口。避免直接 spawn `codex.cmd`（Windows 需要 shell 且难看住孙进程），
 * 优先返回原生 codex.exe，其次回到 npm 包里的 codex.js 交给当前 node 执行。
 * 可用 ANTIGRAVITY_CODEX 覆盖。
 */
export function resolveCodexCommand() {
  const override = String(process.env.ANTIGRAVITY_CODEX ?? '').trim()
  if (override !== '') return asScript(override)
  for (const dir of pathDirs()) {
    const js = join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    if (existsSync(js)) {
      const native = nativeCodexBinary(js)
      return asScript(native !== null ? native : js)
    }
    const exe = join(dir, 'codex.exe')
    if (existsSync(exe)) return asScript(exe)
  }
  return null
}

/**
 * 子进程环境：只有用当前 node/electron 执行 JS 包装脚本时才设置 ELECTRON_RUN_AS_NODE；
 * 启动原生 exe 时删除它，避免把宿主的 Electron 标志透传给 CLI 及其子进程。
 */
export function buildChildEnv(resolved, extra = {}) {
  const env = { ...process.env, ...extra }
  if (resolved !== null && resolved !== undefined && resolved.command === process.execPath) env.ELECTRON_RUN_AS_NODE = '1'
  else delete env.ELECTRON_RUN_AS_NODE
  return env
}

/** 解析本机 Claude Code CLI 入口（原生 claude.exe；可用 ANTIGRAVITY_CLAUDE 覆盖）。 */
export function resolveClaudeCommand() {
  const override = String(process.env.ANTIGRAVITY_CLAUDE ?? '').trim()
  if (override !== '') return asScript(override)
  for (const dir of pathDirs()) {
    // 官方原生安装器把 claude.exe / claude 直接放进 PATH 目录，不在 npm 包路径里。
    const direct = join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude')
    if (existsSync(direct)) return asScript(direct)
    const exe = join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
    if (existsSync(exe)) return asScript(exe)
    const wrapper = join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'cli-wrapper.cjs')
    if (existsSync(wrapper)) return asScript(wrapper)
  }
  return null
}

export function resolveEngineCommand(engine) {
  if (engine === 'codex') return resolveCodexCommand()
  if (engine === 'claude') return resolveClaudeCommand()
  return null
}

/** 本机三个引擎的可用性（给面板/状态用，不启动进程）。 */
export function engineAvailability() {
  return {
    antigravity: true,
    codex: resolveCodexCommand() !== null,
    claude: resolveClaudeCommand() !== null,
  }
}
