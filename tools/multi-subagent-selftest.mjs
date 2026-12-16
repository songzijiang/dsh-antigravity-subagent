/**
 * dsh-multi-subagent 多引擎自测（不启动任何 CLI、不碰真实 ~/.dsh）。
 * 跑法：node tools/multi-subagent-selftest.mjs
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createAntigravityTool } from '../lib/delegate.mjs'
import { TOOL_NAME, STATUS_TOOL_NAME } from '../lib/identity.mjs'
import { parseCodexProviderConfig } from '../lib/cli-config.mjs'
import { mergeClaudeModels, normalizeCodexDebugModels } from '../lib/cli-models.mjs'
import { normalizeClaudeCachedUsage, normalizeCodexRateLimits, normalizeDeepSeekBalance } from '../lib/cli-quota.mjs'
import { hintTextFor, promptPresetInfo, PROMPT_PRESETS } from '../lib/prompts.mjs'
import { ENGINE_EFFORT_OPTIONS, isValidEngineEffort, isValidModelId } from '../lib/settings.mjs'
import { createStatusTool } from '../lib/status.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const client = readFileSync(join(root, 'lib', 'client.js'), 'utf8')

let failures = 0
function check(name, body) {
  try {
    body()
    console.log(`  ok   ${name}`)
  } catch (error) {
    failures += 1
    console.log(`  FAIL ${name}\n       ${error?.message ?? error}`)
  }
}

console.log('dsh-multi-subagent 自测')

check('包名/版本/元数据与发布文件清单', () => {
  assert.equal(pkg.name, 'dsh-multi-subagent')
  assert.equal(pkg.version, '0.4.0')
  assert.equal(pkg.meta.title, '多引擎子代理')
  assert.equal(pkg.repository.url, 'git+https://github.com/songzijiang/dsh-multi-subagent.git')
  assert.ok(pkg.files.includes('lib/identity.mjs'))
  for (const file of pkg.files) {
    if (file.includes('*')) continue
    assert.ok(existsSync(join(root, file)), `包清单文件不存在: ${file}`)
  }
})

check('工具名改为通用名且描述不再诱导 agy', () => {
  assert.equal(TOOL_NAME, 'ext_subagent')
  assert.equal(STATUS_TOOL_NAME, 'ext_subagent_status')
  const delegate = createAntigravityTool({ getSubagents: () => undefined, store: { forSession: () => ({}) }, runs: {}, log: {} })
  const status = createStatusTool({ runs: {}, log: {} })
  assert.equal(delegate.name, 'ext_subagent')
  assert.equal(status.name, 'ext_subagent_status')
  assert.ok(!delegate.description.includes('antigravity_status'))
  assert.ok(!delegate.description.includes('agy调用中'))
  assert.ok(delegate.description.includes('ext_subagent_status'))
  assert.ok(!status.description.includes('antigravity 调用'))
  assert.ok(status.description.includes('ext_subagent 调用'))
  assert.ok(!status.description.includes('ext_subagent_status 调用'))
})

check('预设提示词按引擎渲染且保留工具名', () => {
  for (const preset of ['passive', 'cautious', 'balanced', 'proactive']) {
    for (const [engine, title] of [['antigravity', 'Antigravity'], ['codex', 'Codex'], ['claude', 'Claude Code']]) {
      const text = hintTextFor({ engine, promptPreset: preset })
      assert.ok(text.includes(title), `${preset}/${engine} 缺少引擎名 ${title}`)
      assert.ok(text.includes('ext_subagent'), `${preset}/${engine} 缺少 ext_subagent`)
      if (preset !== 'passive') {
        assert.ok(text.includes('ext_subagent_status'), `${preset}/${engine} 缺少 ext_subagent_status`)
      }
      assert.ok(!text.includes('{title}') && !text.includes('{tool}') && !text.includes('{statusTool}'))
    }
    const claude = hintTextFor({ engine: 'claude', promptPreset: preset })
    const codex = hintTextFor({ engine: 'codex', promptPreset: preset })
    assert.ok(!claude.includes('Antigravity') && !claude.includes('agy'), `${preset}/claude 仍有旧引擎名`)
    assert.ok(!codex.includes('Antigravity') && !codex.includes('agy'), `${preset}/codex 仍有旧引擎名`)
    assert.notEqual(claude, codex)
  }
  const codexInfo = promptPresetInfo('codex')
  assert.equal(codexInfo.length, 5)
  assert.ok(codexInfo.find((item) => item.id === 'balanced').description.includes('Codex'))
  assert.ok(PROMPT_PRESETS.find((item) => item.id === 'balanced').text.includes('Antigravity'))
  assert.equal(hintTextFor({ engine: 'codex', promptPreset: 'custom', customPrompt: '原始自定义规则' }), '原始自定义规则')
})

check('前端按引擎切换图标并使用新 API/模块 ID', () => {
  assert.ok(client.includes("id: 'dsh-multi-subagent'"))
  assert.ok(client.includes("const STATE_URL = '/api/dsh-multi-subagent/state'"))
  assert.ok(client.includes('iconSrcForEngine(engine)'))
  assert.ok(client.includes("key: 'ext_subagent'"))
  assert.ok(client.includes("key: 'antigravity'"))
  assert.ok(client.includes("setLiveEngine(hit.engine)"))
  assert.ok(client.includes('__ModuleLoader__'))
  assert.ok(client.includes('const measureAnchor = React.useCallback('))
  assert.ok(client.includes('maxHeight: anchor.maxHeight'))
})

check('面板锚点始终留在视口内', () => {
  const start = client.indexOf('      const measureAnchor = React.useCallback(')
  const endMark = '}, [])'
  const end = client.indexOf(endMark, start)
  assert.ok(start >= 0 && end > start, '未找到 measureAnchor')
  const source = `${client.slice(start, end + endMark.length)}; return measureAnchor`
  const react = { useCallback: (fn) => fn }
  for (let vh = 300; vh <= 1100; vh += 50) {
    for (let top = 20; top <= vh - 34; top += 15) {
      const rect = { top, bottom: top + 34, left: 30 }
      const triggerRef = { current: { getBoundingClientRect: () => rect } }
      const fakeWindow = { innerWidth: 800, innerHeight: vh, visualViewport: null }
      const measureAnchor = new Function('React', 'window', 'document', 'triggerRef', source)(
        react,
        fakeWindow,
        { documentElement: { clientWidth: 800, clientHeight: vh } },
        triggerRef,
      )
      const anchor = measureAnchor()
      const panelTop = typeof anchor.top === 'number' ? anchor.top : vh - anchor.bottom - anchor.maxHeight
      const panelBottom = panelTop + anchor.maxHeight
      assert.ok(panelTop >= 8 - 0.01, `top=${panelTop} vh=${vh} triggerTop=${top}`)
      assert.ok(panelBottom <= vh - 8 + 0.01, `bottom=${panelBottom} vh=${vh} triggerTop=${top}`)
      assert.ok(anchor.left >= 8 && anchor.left + anchor.width <= 792, '横向越界')
    }
  }
})

check('CLI 模型 ID 支持 [1M] 后缀，effort 允许 Codex 的 max/minimal', () => {
  assert.ok(isValidModelId('deepseek-flash[1M]'))
  assert.ok(isValidModelId('claude-opus-4-6[1m]'))
  assert.ok(!isValidModelId('bad model'))
  assert.ok(!isValidModelId('x;rm -rf'))
  assert.ok(isValidEngineEffort('codex', 'max'))
  assert.ok(isValidEngineEffort('codex', 'minimal'))
  assert.ok(ENGINE_EFFORT_OPTIONS.codex.includes('max'))
})

check('Codex debug models 过滤隐藏项并按 priority 排序，保留 effort', () => {
  const models = normalizeCodexDebugModels({
    models: [
      { slug: 'hidden-model', display_name: 'Hidden', visibility: 'hide', priority: 0 },
      {
        slug: 'second',
        display_name: 'Second Model',
        priority: 20,
        supported_reasoning_levels: [{ effort: 'low' }, { effort: 'max' }, { effort: 'low' }],
        default_reasoning_level: 'max',
      },
      {
        slug: 'first',
        display_name: 'First Model',
        priority: 10,
        supported_reasoning_levels: [{ effort: 'high' }],
        default_reasoning_level: 'high',
      },
    ],
  })
  assert.deepEqual(models.map((item) => item.id), ['first', 'second'])
  assert.equal(models[0].label, 'First Model')
  assert.equal(models[0].defaultEffort, 'high')
  assert.deepEqual(models[1].efforts, ['low', 'max'])
  assert.equal(models[1].defaultEffort, 'max')
})

check('Claude 模型合并 settings 模型值与 DeepSeek 目录并去重', () => {
  const models = mergeClaudeModels(
    {
      ANTHROPIC_MODEL: 'deepseek-flash[1M]',
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'deepseek-flash',
      CLAUDE_CODE_SUBAGENT_MODEL: 'deepseek-flash',
    },
    [
      { id: 'deepseek-flash', name: 'DeepSeek Flash' },
      { id: 'deepseek-v4-pro', name: 'DeepSeek Pro' },
    ],
    { fallbackAliases: false },
  )
  assert.deepEqual(models.map((item) => item.id), ['deepseek-flash[1M]', 'deepseek-flash', 'deepseek-v4-pro'])
  assert.equal(models[2].label, 'DeepSeek Pro')
  const aliases = mergeClaudeModels({}, [], { fallbackAliases: true })
  assert.deepEqual(aliases.map((item) => item.id), ['sonnet', 'opus', 'haiku'])
})

check('DeepSeek 余额归一与等级', () => {
  const balance = normalizeDeepSeekBalance({
    is_available: true,
    balance_infos: [{ currency: 'CNY', total_balance: '4100.77', granted_balance: '0.00', topped_up_balance: '4100.77' }],
  })
  assert.equal(balance.ok, true)
  assert.equal(balance.mode, 'balance')
  assert.equal(balance.provider, 'DeepSeek')
  assert.equal(balance.total, 4100.77)
  assert.equal(balance.level, 'green')
  assert.equal(balance.shared, true)
  const low = normalizeDeepSeekBalance({
    is_available: true,
    balance_infos: [{ currency: 'CNY', total_balance: '5.00', granted_balance: '0', topped_up_balance: '5.00' }],
  })
  assert.equal(low.level, 'yellow')
  const empty = normalizeDeepSeekBalance({ is_available: false, balance_infos: [] })
  assert.equal(empty.ok, false)
})

check('Codex 官方 rateLimits 归一为 5h/周 剩余比例', () => {
  const quota = normalizeCodexRateLimits({
    rateLimits: {
      limitId: 'codex',
      limitName: null,
      primary: { usedPercent: 42, windowDurationMins: 300, resetsAt: 1760000000 },
      secondary: { usedPercent: 9, windowDurationMins: 10080, resetsAt: 1760200000 },
    },
  })
  assert.equal(quota.ok, true)
  assert.equal(quota.mode, 'buckets')
  assert.equal(quota.provider, 'OpenAI')
  const group = quota.groups[0]
  assert.equal(group.label, 'Codex')
  assert.deepEqual(group.buckets.map((bucket) => bucket.label), ['5h', '周'])
  assert.equal(group.buckets[0].usedPercent, 42)
  assert.equal(group.buckets[0].remaining, 0.58)
  assert.ok(group.buckets[0].resetAt.startsWith('2025-'))
  assert.equal(quota.level, 'green')
  const multi = normalizeCodexRateLimits({
    rateLimitsByLimitId: {
      codex: { primary: { usedPercent: 97, windowDurationMins: 300 } },
      other: { limitName: 'Other', primary: { usedPercent: 20, windowDurationMins: 1440 } },
    },
  })
  assert.equal(multi.groups.length, 2)
  assert.equal(multi.level, 'red')
})

check('Claude cachedUsageUtilization 兼容旧版五小时/周与新版 limits[]', () => {
  const legacy = normalizeClaudeCachedUsage({
    fetchedAtMs: 1789933772292,
    utilization: {
      five_hour: { utilization: 62, resets_at: '2026-09-20T22:20:00.095287+00:00' },
      seven_day: { utilization: 30, resets_at: '2026-09-27T00:00:00+00:00' },
    },
  })
  assert.equal(legacy.ok, true)
  assert.deepEqual(legacy.groups[0].buckets.map((bucket) => bucket.label), ['5h', '周'])
  assert.equal(legacy.groups[0].buckets[0].remaining, 0.38)
  assert.equal(legacy.cachedAt, 1789933772292)
  const newer = normalizeClaudeCachedUsage({
    utilization: {
      limits: [
        { kind: 'session', percent: 50, resets_at: '2026-09-20T22:20:00+00:00' },
        { kind: 'weekly_all', percent: 85, resets_at: '2026-09-27T00:00:00+00:00' },
        {
          kind: 'weekly_scoped',
          percent: 10,
          scope: { model: { display_name: 'Fable' } },
          resets_at: '2026-09-27T00:00:00+00:00',
        },
      ],
    },
  })
  assert.equal(newer.groups[0].buckets.length, 3)
  assert.equal(newer.groups[0].buckets[2].label, 'Fable · 周')
  assert.equal(newer.level, 'yellow')
  assert.equal(normalizeClaudeCachedUsage(null).ok, false)
})

check('前端/路由已接入模型下拉与多引擎额度', () => {
  assert.ok(client.includes("const MODELS_URL = '/api/dsh-multi-subagent/models'"))
  assert.ok(client.includes('const loadUniqueModels = React.useCallback('))
  assert.ok(client.includes('function GenericQuotaCard(props)'))
  assert.ok(client.includes('h(CustomSelect, {\n                      id: \'model\''))
  assert.ok(!client.includes('当前引擎不提供额度预检'))
  const routes = readFileSync(join(root, 'lib', 'routes.mjs'), 'utf8')
  assert.ok(routes.includes("export const MODELS_PATH = '/api/dsh-multi-subagent/models'"))
  assert.ok(routes.includes('const modelsHandler = async'))
  assert.ok(routes.includes('readEngineQuota(effective.engine'))
})

check('Codex provider TOML 解析不被行尾注释干扰', () => {
  const config = parseCodexProviderConfig(
    [
      'model = "deepseek-flash"',
      'model_provider = "deepseek" # "prod"',
      '[model_providers.deepseek] # "quoted comment"',
      'name = "deepseek" # "alt name"',
      'base_url = "https://api.deepseek.com" # "prod endpoint"',
      'env_key = "TEST_CODEX_KEY" # "fallback"',
      'requires_openai_auth = false',
      '',
    ].join('\n'),
    { TEST_CODEX_KEY: 'sk-test-only' },
  )
  assert.equal(config.providerId, 'deepseek')
  assert.equal(config.name, 'deepseek')
  assert.equal(config.baseUrl, 'https://api.deepseek.com')
  assert.equal(config.envKey, 'TEST_CODEX_KEY')
  assert.equal(config.token, 'sk-test-only')
  assert.equal(config.requiresOpenaiAuth, false)
})

check('修复审阅问题：follow 不按列表首项裁剪 effort；RPC 临时失败不写成功缓存', () => {
  assert.ok(client.includes('const activeCliModel = engineModel === \'follow\' ? null : selectedCliModel'))
  assert.ok(client.includes('const item = next === \'follow\' ? null : cliModelList.find'))
  const quotaSource = readFileSync(join(root, 'lib', 'cli-quota.mjs'), 'utf8')
  assert.ok(quotaSource.includes("return { ok: false, error: reason || 'Codex 官方额度查询失败' }"))
  assert.ok(!quotaSource.includes('Codex 官方额度暂不可用'))
})

if (failures > 0) {
  console.log(`\n${failures} 项失败`)
  process.exit(1)
}
console.log('\n全部通过')
