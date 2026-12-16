/**
 * 读取 Claude Code / Codex 的本机配置，供模型目录与额度显示使用。
 *
 * 只在本进程内把已有的凭据用于对应服务商的 API 请求。
 * 任何导出值都不得写入日志或 HTTP 响应。
 */

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function parseJsonFile(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

/** Claude Code 的 settings.json / settings.local.json 的 env 合并，进程环境变量优先。 */
export function readClaudeSettingsEnv() {
  const env = {}
  for (const name of ['settings.json', 'settings.local.json']) {
    const parsed = parseJsonFile(join(homedir(), '.claude', name))
    const source = parsed && typeof parsed.env === 'object' && parsed.env !== null ? parsed.env : null
    if (source === null) continue
    for (const [key, value] of Object.entries(source)) {
      if (typeof value === 'string') env[key] = value
    }
  }
  for (const key of [
    'ANTHROPIC_AUTH_TOKEN',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_BASE_URL',
    'ANTHROPIC_MODEL',
    'ANTHROPIC_DEFAULT_OPUS_MODEL',
    'ANTHROPIC_DEFAULT_SONNET_MODEL',
    'ANTHROPIC_DEFAULT_HAIKU_MODEL',
    'ANTHROPIC_DEFAULT_FABLE_MODEL',
    'CLAUDE_CODE_SUBAGENT_MODEL',
    'DEEPSEEK_API_KEY',
  ]) {
    if (typeof process.env[key] === 'string' && process.env[key] !== '') env[key] = process.env[key]
  }
  return env
}

export function claudeApiToken(env) {
  const value = env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || env.DEEPSEEK_API_KEY || ''
  return typeof value === 'string' ? value.trim() : ''
}

/** 指向 DeepSeek 的 base_url 返回其源站，用于调公开的 /models 与 /user/balance。 */
export function deepseekOriginOf(baseUrl) {
  if (typeof baseUrl !== 'string' || baseUrl.trim() === '') return ''
  try {
    const url = new URL(baseUrl)
    if (/(^|\.)deepseek\.com$/i.test(url.hostname)) return url.origin
  } catch {
    /* 非法 URL 按非 DeepSeek 处理 */
  }
  return ''
}

export function isOfficialAnthropicBase(baseUrl) {
  if (typeof baseUrl !== 'string' || baseUrl.trim() === '') return true
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    return host === 'api.anthropic.com' || host === 'claude.ai' || host.endsWith('.anthropic.com')
  } catch {
    return false
  }
}

function unquoteToml(raw) {
  const value = String(raw ?? '').trim()
  if (value.startsWith('"')) {
    let escaped = false
    for (let index = 1; index < value.length; index += 1) {
      const char = value[index]
      if (char === '"' && !escaped) {
        return value.slice(1, index).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      }
      if (char === '\\' && !escaped) escaped = true
      else escaped = false
    }
  }
  if (value.startsWith("'")) {
    const end = value.indexOf("'", 1)
    if (end > 0) return value.slice(1, end)
  }
  return value.replace(/\s+#.*$/, '').trim()
}

/**
 * 解析 ~/.codex/config.toml 的当前 provider（只需要标准 TOML 的基础键值）。
 * 返回的 token 只供本进程发起额度请求，不可序列化进响应。
 */
export function parseCodexProviderConfig(text, env = process.env) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { providerId: 'openai', name: 'OpenAI', baseUrl: '', envKey: '', token: '', requiresOpenaiAuth: true }
  }
  const firstHeader = text.search(/^\s*\[/m)
  const top = firstHeader >= 0 ? text.slice(0, firstHeader) : text
  const providerMatch = top.match(/^\s*model_provider\s*=\s*(.+?)\s*$/m)
  const providerId = providerMatch ? unquoteToml(providerMatch[1]) : 'openai'
  const values = {}
  let inProvider = false
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed.startsWith('[')) {
      const header = trimmed.match(/^\[model_providers\.([^\]]+)\]\s*(?:#.*)?$/)
      inProvider = Boolean(header && unquoteToml(header[1]) === providerId)
      continue
    }
    if (!inProvider) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    if (['name', 'base_url', 'env_key', 'experimental_bearer_token', 'requires_openai_auth'].includes(key)) {
      values[key] = unquoteToml(trimmed.slice(eq + 1))
    }
  }
  const envKey = typeof values.env_key === 'string' ? values.env_key : ''
  const token = String(values.experimental_bearer_token || (envKey ? env?.[envKey] || '' : '') || '').trim()
  return {
    providerId,
    name: String(values.name || providerId || 'Codex'),
    baseUrl: String(values.base_url || ''),
    envKey,
    token,
    requiresOpenaiAuth: values.requires_openai_auth === 'true',
  }
}

export function readCodexProvider() {
  try {
    return parseCodexProviderConfig(readFileSync(join(homedir(), '.codex', 'config.toml'), 'utf8'))
  } catch {
    return parseCodexProviderConfig('')
  }
}
