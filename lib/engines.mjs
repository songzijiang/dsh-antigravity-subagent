/**
 * 外部子代理引擎元数据与 CLI 入口解析（宿主 / shim 共用）。
 * Antigravity 保留既有 provider 名 `antigravity`；Codex / Claude Code 各用独立 ACP provider。
 */

import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'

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
 * 解析本机 Codex CLI 入口。避免直接 spawn `codex.cmd`（Windows 需要 shell 且难看住孙进程），
 * 优先返回 npm 包里的 codex.js 交给当前 node 执行。可用 ANTIGRAVITY_CODEX 覆盖。
 */
export function resolveCodexCommand() {
  const override = String(process.env.ANTIGRAVITY_CODEX ?? '').trim()
  if (override !== '') return asScript(override)
  for (const dir of pathDirs()) {
    const js = join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    if (existsSync(js)) return asScript(js)
    const exe = join(dir, 'codex.exe')
    if (existsSync(exe)) return asScript(exe)
  }
  return null
}

/** 解析本机 Claude Code CLI 入口（原生 claude.exe；可用 ANTIGRAVITY_CLAUDE 覆盖）。 */
export function resolveClaudeCommand() {
  const override = String(process.env.ANTIGRAVITY_CLAUDE ?? '').trim()
  if (override !== '') return asScript(override)
  for (const dir of pathDirs()) {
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
