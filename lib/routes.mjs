/**
 * 输入框图标的数据面。
 *
 *   GET  /api/dsh-multi-subagent/state?sid=<会话 id>
 *        → 全局设置 + 该会话生效值（无 sid 时 session 为 null）
 *   POST /api/dsh-multi-subagent/state  { sid?, enabled?, permission?, model?, promptPreset?, customPrompt?, refreshModels? }
 *        → 写入全局，并同步该会话副本
 *   GET  /api/dsh-multi-subagent/events?limit=<n>
 *        → 实时进度日志的尾部若干行（agy 的思考 / 工具 / 状态 / 权限 / 用量）
 *   GET  /api/dsh-multi-subagent/quota?sid=<会话 id>&force=1
 *        → 当前模型所属额度组的剩余量：level（green/yellow/red/gray）+ 两组明细
 *          插件关闭时直接返回 gray，不起 agy 进程
 */

import { execFile } from 'node:child_process'

import { readEngineModels } from './cli-models.mjs'
import { readEngineQuota } from './cli-quota.mjs'
import { mountWebServerRoutes, readJsonBody, sendJson, verifyLocalRequest } from './http-utils.mjs'
import { engineAvailability, engineInfo } from './engines.mjs'
import { readLiveTail } from './live-log.mjs'
import { promptPresetInfo } from './prompts.mjs'
import { quotaGroupOf, quotaLevel, readQuota } from './quota.mjs'
import {
  MAX_CUSTOM_PROMPT_LENGTH,
  ENGINE_IDS,
  agyExecutable,
  cleanCustomPrompt,
  isValidEngine,
  isValidEngineEffort,
  isValidModelId,
  isValidPromptPreset,
  liveLogPath,
  messageOf,
  suppressAgyUpdateCheck,
} from './settings.mjs'

export const STATE_PATH = '/api/dsh-multi-subagent/state'
export const RUNS_PATH = '/api/dsh-multi-subagent/runs'
export const EVENTS_PATH = '/api/dsh-multi-subagent/events'
export const QUOTA_PATH = '/api/dsh-multi-subagent/quota'
export const MODELS_PATH = '/api/dsh-multi-subagent/models'
const MAX_BODY_BYTES = 16 * 1024

/** 只读尾部这么多字节，避免整份日志进内存。 */
const LIVE_TAIL_BYTES = 256 * 1024
const LIVE_DEFAULT_LINES = 200
const LIVE_MAX_LINES = 1000

/** 跑一次 `agy models`，解析 `id<TAB>label` 清单。 */
function listModels() {
  return new Promise((resolve) => {
    suppressAgyUpdateCheck()
    execFile(
      agyExecutable(),
      ['models'],
      { timeout: 30_000, windowsHide: true, maxBuffer: 256 * 1024 },
      (error, stdout) => {
        if (error) {
          resolve({ error: messageOf(error) })
          return
        }
        const models = String(stdout)
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line !== '')
          .map((line) => {
            const [rawId, ...rest] = line.split('\t')
            const id = (rawId ?? '').trim()
            if (id === '') return null
            const label = rest.join(' ').trim()
            return { id, label: label === '' ? id : label }
          })
          .filter((entry) => entry !== null)
        resolve({ models })
      },
    )
  })
}

function sidOf(req) {
  try {
    const url = new URL(req?.url ?? '/', 'http://127.0.0.1')
    return (url.searchParams.get('sid') ?? '').trim()
  } catch {
    return ''
  }
}

export function mountStateRoutes(ctx, { store, runs, log }) {
  const promptPresetsByEngine = Object.fromEntries(ENGINE_IDS.map((engine) => [engine, promptPresetInfo(engine)]))
  const engines = engineInfo()
  /** 设置响应都带上挡位元数据，前端不用硬编码文案。 */
  const withPromptInfo = (value) => ({
    promptPresets: promptPresetInfo(),
    promptPresetsByEngine,
    engines,
    engineAvailability: engineAvailability(),
    maxCustomPromptLength: MAX_CUSTOM_PROMPT_LENGTH,
    ...value,
  })

  const stateHandler = async (req, res) => {
    try {
      const guard = verifyLocalRequest(req, { requireJson: true })
      if (!guard.ok) {
        sendJson(res, guard.status, { ok: false, error: guard.error })
        return
      }
      const method = String(req?.method ?? 'GET').toUpperCase()

      if (method === 'GET' || method === 'HEAD') {
        const sid = sidOf(req)
        sendJson(res, 200, withPromptInfo({
          ok: true,
          global: store.global(),
          session: sid === '' ? null : store.forSession(sid),
          usage: sid === '' ? null : store.usage(sid),
          sid,
        }))
        return
      }

      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }

      const body = await readJsonBody(req, MAX_BODY_BYTES)
      if (body.error !== undefined) {
        sendJson(res, 400, { ok: false, error: body.error }, { close: body.shouldDestroy === true, req })
        return
      }

      const payload = body.value ?? {}
      const sid = typeof payload.sid === 'string' ? payload.sid.trim() : ''

      if (payload.refreshModels === true) {
        const listed = await listModels()
        if (listed.error !== undefined || !Array.isArray(listed.models) || listed.models.length === 0) {
          sendJson(res, 502, { ok: false, error: `agy-models-failed: ${listed.error ?? 'empty'}` })
          return
        }
        const next = store.update({ models: listed.models }, sid)
        sendJson(res, 200, withPromptInfo({
          ok: true,
          changed: true,
          global: next,
          session: sid === '' ? null : store.forSession(sid),
          usage: sid === '' ? null : store.usage(sid),
          sid,
        }))
        return
      }

      const patch = {}
      if (typeof payload.enabled === 'boolean') patch.enabled = payload.enabled
      if (payload.engine !== undefined) {
        if (!isValidEngine(payload.engine)) {
          sendJson(res, 400, { ok: false, error: 'invalid-engine' })
          return
        }
        patch.engine = payload.engine
      }
      if (payload.permission === 'allow' || payload.permission === 'reject') patch.permission = payload.permission
      if (typeof payload.acpLog === 'boolean') patch.acpLog = payload.acpLog
      if (payload.model !== undefined) {
        const model = typeof payload.model === 'string' ? payload.model.trim() : ''
        if (!isValidModelId(model)) {
          sendJson(res, 400, { ok: false, error: 'invalid-model' })
          return
        }
        patch.model = model
      }
      for (const key of ['codexModel', 'claudeModel']) {
        if (payload[key] === undefined) continue
        const model = typeof payload[key] === 'string' ? payload[key].trim() : ''
        if (!isValidModelId(model)) {
          sendJson(res, 400, { ok: false, error: 'invalid-model' })
          return
        }
        patch[key] = model
      }
      for (const [key, engine] of [['codexEffort', 'codex'], ['claudeEffort', 'claude']]) {
        if (payload[key] === undefined) continue
        if (!isValidEngineEffort(engine, payload[key])) {
          sendJson(res, 400, { ok: false, error: 'invalid-effort' })
          return
        }
        patch[key] = payload[key]
      }
      if (payload.promptPreset !== undefined) {
        if (!isValidPromptPreset(payload.promptPreset)) {
          sendJson(res, 400, { ok: false, error: 'invalid-prompt-preset' })
          return
        }
        patch.promptPreset = payload.promptPreset
      }
      if (payload.customPrompt !== undefined) {
        if (typeof payload.customPrompt !== 'string') {
          sendJson(res, 400, { ok: false, error: 'invalid-custom-prompt' })
          return
        }
        const customPrompt = cleanCustomPrompt(payload.customPrompt)
        if (customPrompt.length > MAX_CUSTOM_PROMPT_LENGTH) {
          sendJson(res, 400, { ok: false, error: 'custom-prompt-too-long' })
          return
        }
        patch.customPrompt = customPrompt
      }

      const currentGlobal = store.global()
      const currentSession = sid === '' ? null : store.forSession(sid)
      // 全局与目标会话快照都要满足「custom 不能配空文本」；两者可能因会话副本而分叉。
      const customEmpty = (preset, custom) => preset === 'custom' && String(custom ?? '').trim() === ''
      if (
        customEmpty(patch.promptPreset ?? currentGlobal.promptPreset, patch.customPrompt ?? currentGlobal.customPrompt) ||
        (currentSession !== null &&
          customEmpty(patch.promptPreset ?? currentSession.promptPreset, patch.customPrompt ?? currentSession.customPrompt))
      ) {
        sendJson(res, 400, { ok: false, error: 'empty-custom-prompt' })
        return
      }
      const hasChange = Object.keys(patch).some(
        (key) =>
          currentGlobal[key] !== patch[key] ||
          (currentSession !== null && Object.prototype.hasOwnProperty.call(currentSession, key) && currentSession[key] !== patch[key]),
      )

      if (!hasChange) {
        // 没有实际变化时按无操作返回，不写盘也不触发披露层重算。
        sendJson(res, 200, withPromptInfo({
          ok: true,
          changed: false,
          global: currentGlobal,
          session: currentSession,
          usage: sid === '' ? null : store.usage(sid),
          sid,
        }))
        return
      }

      const next = store.update(patch, sid)
      sendJson(res, 200, withPromptInfo({
        ok: true,
        changed: true,
        global: next,
        session: sid === '' ? null : store.forSession(sid),
        usage: sid === '' ? null : store.usage(sid),
        sid,
      }))
    } catch (error) {
      log?.warn?.(`状态接口出错：${messageOf(error)}`)
      sendJson(res, 500, { ok: false, error: 'internal-error' })
    }
  }

  const runsHandler = async (req, res) => {
    try {
      const guard = verifyLocalRequest(req, { requireJson: true })
      if (!guard.ok) {
        sendJson(res, guard.status, { ok: false, error: guard.error })
        return
      }
      const method = String(req?.method ?? 'GET').toUpperCase()

      if (method === 'GET' || method === 'HEAD') {
        // 按会话过滤：面板里只该看到本窗口发起的运行。
        const sid = sidOf(req)
        sendJson(res, 200, { ok: true, runs: runs?.list?.(sid) ?? [], sid })
        return
      }

      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }

      const body = await readJsonBody(req, MAX_BODY_BYTES)
      if (body.error !== undefined) {
        sendJson(res, 400, { ok: false, error: body.error }, { close: body.shouldDestroy === true, req })
        return
      }

      const payload = body.value ?? {}
      if (payload.action === 'kill') {
        if (typeof payload.callId === 'string' && payload.callId !== '') {
          const result = runs?.killByCallId?.(payload.callId) ?? { found: false }
          sendJson(res, 200, {
            ok: true,
            requested: result.found === true,
            ...(result.id ? { id: result.id } : {}),
          })
          return
        }
        if (typeof payload.id === 'string' && payload.id !== '') {
          const result =
            typeof runs?.killById === 'function'
              ? runs.killById(payload.id)
              : { found: (void runs?.dispose?.(payload.id), true) }
          sendJson(res, 200, { ok: true, requested: result.found === true })
          return
        }
        sendJson(res, 400, { ok: false, error: 'missing-target' })
        return
      }

      sendJson(res, 400, { ok: false, error: 'unknown-action' })
    } catch (error) {
      log?.warn?.(`运行状态接口出错：${messageOf(error)}`)
      sendJson(res, 500, { ok: false, error: 'internal-error' })
    }
  }

  const eventsHandler = async (req, res) => {
    try {
      const guard = verifyLocalRequest(req, { requireJson: true })
      if (!guard.ok) {
        sendJson(res, guard.status, { ok: false, error: guard.error })
        return
      }
      const method = String(req?.method ?? 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      let limit = LIVE_DEFAULT_LINES
      let offset = -1
      try {
        const url = new URL(req?.url ?? '/', 'http://127.0.0.1')
        const raw = Number(url.searchParams.get('limit') ?? '')
        if (Number.isFinite(raw) && raw > 0) limit = Math.min(Math.floor(raw), LIVE_MAX_LINES)
        const rawOffset = Number(url.searchParams.get('offset') ?? '')
        if (Number.isFinite(rawOffset) && rawOffset >= 0) offset = Math.floor(rawOffset)
      } catch {
        /* 用默认值 */
      }
      const tail = readLiveTail(liveLogPath(), limit, { maxBytes: LIVE_TAIL_BYTES, offset })
      sendJson(res, 200, {
        ok: true,
        events: tail.events,
        truncated: tail.truncated,
        offset: tail.offset,
        reset: tail.reset,
      })
    } catch (error) {
      log?.warn?.(`实时日志接口出错：${messageOf(error)}`)
      sendJson(res, 500, { ok: false, error: 'internal-error' })
    }
  }

  const modelsHandler = async (req, res) => {
    try {
      const guard = verifyLocalRequest(req, { requireJson: true })
      if (!guard.ok) {
        sendJson(res, guard.status, { ok: false, error: guard.error })
        return
      }
      const method = String(req?.method ?? 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      let engine = ''
      let force = false
      let cacheOnly = false
      let maxAgeMs
      try {
        const url = new URL(req?.url ?? '/', 'http://127.0.0.1')
        engine = (url.searchParams.get('engine') ?? '').trim()
        force = url.searchParams.get('force') === '1'
        cacheOnly = url.searchParams.get('cacheOnly') === '1'
        const raw = Number(url.searchParams.get('maxAge') ?? '')
        if (Number.isFinite(raw) && raw >= 0) maxAgeMs = raw
      } catch {
        /* 用默认值 */
      }
      if (engine !== 'codex' && engine !== 'claude') {
        sendJson(res, 400, { ok: false, error: 'invalid-engine' })
        return
      }
      const options = { force, cacheOnly }
      if (maxAgeMs !== undefined) options.maxAgeMs = maxAgeMs
      const result = await readEngineModels(engine, options)
      sendJson(res, 200, { ...result, ok: true, engine })
    } catch (error) {
      log?.warn?.(`模型目录接口出错：${messageOf(error)}`)
      sendJson(res, 500, { ok: false, error: 'internal-error' })
    }
  }

  const quotaHandler = async (req, res) => {
    try {
      const guard = verifyLocalRequest(req, { requireJson: true })
      if (!guard.ok) {
        sendJson(res, guard.status, { ok: false, error: guard.error })
        return
      }
      const method = String(req?.method ?? 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      const sid = sidOf(req)
      const effective = sid === '' ? store.global() : store.forSession(sid)
      let force = false
      // 默认 10 分钟：复用最近一次结果，不反复起 agy 进程。
      // 手动刷新传 force=1；cacheOnly=1 只读内存缓存、没有就返回未检查，绝不查 agy。
      let maxAgeMs = 10 * 60 * 1000
      let cacheOnly = false
      try {
        const url = new URL(req?.url ?? '/', 'http://127.0.0.1')
        force = url.searchParams.get('force') === '1'
        cacheOnly = url.searchParams.get('cacheOnly') === '1'
        const raw = Number(url.searchParams.get('maxAge') ?? '')
        if (Number.isFinite(raw) && raw >= 0) maxAgeMs = raw
      } catch {
        /* 用默认值 */
      }
      // 插件关闭时永远不查额度，状态点固定灰。
      if (effective.enabled !== true) {
        sendJson(res, 200, {
          ok: true,
          enabled: false,
          engine: effective.engine,
          mode: 'unavailable',
          model: effective.model,
          group: null,
          level: 'gray',
          levels: null,
          quota: null,
          checkedAt: 0,
        })
        return
      }
      if (effective.engine !== 'antigravity') {
        const options = { force, cacheOnly }
        if (Number.isFinite(maxAgeMs) && maxAgeMs >= 0) options.maxAgeMs = maxAgeMs
        const result = await readEngineQuota(effective.engine, options)
        sendJson(res, 200, { ...result, ok: true, enabled: true, engine: effective.engine })
        return
      }
      const result = await readQuota({ force, maxAgeMs, cacheOnly })
      const group = quotaGroupOf(effective.model)
      // 查询失败但有上一次结果时继续显示旧值（stale），避免面板闪成「未知」。
      const groups = result.groups ?? null
      const levels = groups
        ? { gemini: quotaLevel(groups.gemini), claude: quotaLevel(groups.claude) }
        : null
      sendJson(res, 200, {
        ok: true,
        enabled: true,
        engine: 'antigravity',
        model: effective.model,
        group,
        level: levels ? levels[group] : 'unknown',
        levels,
        quota: groups,
        notChecked: result.notChecked === true,
        stale: result.stale === true,
        checkedAt: result.checkedAt ?? 0,
        ...(result.ok ? {} : { error: result.error ?? 'quota-unavailable' }),
      })
    } catch (error) {
      log?.warn?.(`额度接口出错：${messageOf(error)}`)
      sendJson(res, 500, { ok: false, error: 'internal-error' })
    }
  }

  return mountWebServerRoutes(
    ctx,
    [
      { kind: 'exact', path: STATE_PATH, handler: stateHandler },
      { kind: 'exact', path: RUNS_PATH, handler: runsHandler },
      { kind: 'exact', path: EVENTS_PATH, handler: eventsHandler },
      { kind: 'exact', path: MODELS_PATH, handler: modelsHandler },
      { kind: 'exact', path: QUOTA_PATH, handler: quotaHandler },
    ],
    { log },
  )
}
