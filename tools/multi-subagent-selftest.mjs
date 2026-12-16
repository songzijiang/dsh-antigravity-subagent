/**
 * dsh-multi-subagent 多引擎自测（不启动任何 CLI、不碰真实 ~/.dsh）。
 * 跑法：node tools/multi-subagent-selftest.mjs
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createAntigravityTool } from '../lib/delegate.mjs'
import { TOOL_NAME, STATUS_TOOL_NAME } from '../lib/identity.mjs'
import { parseCodexProviderConfig } from '../lib/cli-config.mjs'
import { mergeClaudeModels, normalizeCodexDebugModels } from '../lib/cli-models.mjs'
import {
  claudeUsageCacheProblem,
  codexQuotaSource,
  isOfficialOpenAiBase,
  normalizeClaudeCachedUsage,
  normalizeCodexRateLimits,
  normalizeDeepSeekBalance,
  handleCodexQuotaRpcMessage,
} from '../lib/cli-quota.mjs'
import { CODEX_PLATFORM_TARGETS, buildChildEnv, resolveCodexCommand } from '../lib/engines.mjs'
import { loadOfficialAcp } from '../lib/acp-loader.mjs'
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

async function checkAsync(name, body) {
  try {
    await body()
    console.log(`  ok   ${name}`)
  } catch (error) {
    failures += 1
    console.log(`  FAIL ${name}\n       ${error?.message ?? error}`)
  }
}

console.log('dsh-multi-subagent 自测')

check('包名/版本/元数据与发布文件清单', () => {
  assert.equal(pkg.name, 'dsh-multi-subagent')
  assert.equal(pkg.version, '0.4.1')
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
  assert.equal(balance.shared, undefined)
  assert.equal(balance.note, '当前引擎经 DeepSeek API 接入')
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

check('三个 ACP 条目用独立子路径与本地化名称', () => {
  for (const [engine, title] of [
    ['antigravity', 'Antigravity ACP 后端'],
    ['codex', 'Codex ACP 后端'],
    ['claude', 'Claude Code ACP 后端'],
  ]) {
    assert.equal(pkg.exports[`./acp-${engine}`], './lib/acp-engine.mjs')
    assert.equal(pkg.exports[`./acp-${engine}/locale/*.json`], `./locale/acp-${engine}/*.json`)
    const zh = JSON.parse(readFileSync(join(root, 'locale', `acp-${engine}`, 'zh.json'), 'utf8'))
    const en = JSON.parse(readFileSync(join(root, 'locale', `acp-${engine}`, 'en.json'), 'utf8'))
    assert.equal(zh.meta.title, title)
    assert.ok(zh.meta.description.length > 0 && en.meta.title.length > 0 && en.meta.description.length > 0)
  }
  assert.ok(pkg.files.includes('lib/acp-engine.mjs'))
  assert.ok(pkg.files.includes('lib/acp-loader.mjs'))
  assert.ok(pkg.files.includes('locale/acp-*/*.json'))
  const wrapper = readFileSync(join(root, 'lib', 'acp-engine.mjs'), 'utf8')
  assert.ok(wrapper.includes("from './acp-loader.mjs'"))
  assert.ok(wrapper.includes('await loadOfficialAcp()'))
  for (const symbol of ['name', 'inject', 'apply', 'Config']) {
    assert.ok(wrapper.includes(`export const ${symbol} = acp.${symbol}`))
  }
  assert.ok(!/\bexport\s+default\b/.test(wrapper))
  const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
  for (const engine of ['antigravity', 'codex', 'claude']) {
    assert.ok(patch.includes(`id: subagent-acp-${engine === 'antigravity' ? 'antigravity' : `antigravity-${engine}`}`))
    assert.ok(patch.includes(`name: dsh-multi-subagent/acp-${engine}`))
  }
  assert.ok(patch.includes('providerName: antigravity-codex') && patch.includes('providerName: antigravity-claude'))
})

await checkAsync('link 安装回退：bare import 失败时从 DSH profile 解析官方 ACP', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-multi-link-'))
  try {
    const profileDir = join(dir, 'profiles', 'alpha')
    const pkgDir = join(profileDir, 'node_modules', '@deepseek-ai', 'dsh-subagent-acp')
    mkdirSync(pkgDir, { recursive: true })
    writeFileSync(
      join(profileDir, 'package.json'),
      JSON.stringify({ name: 'fake-profile', private: true, dependencies: { '@deepseek-ai/dsh-subagent-acp': '0.0.0' } }),
    )
    writeFileSync(
      join(pkgDir, 'package.json'),
      JSON.stringify({
        name: '@deepseek-ai/dsh-subagent-acp',
        version: '0.0.0',
        type: 'module',
        exports: { '.': './index.js' },
      }),
    )
    writeFileSync(
      join(pkgDir, 'index.js'),
      "export const name = 'fake-acp'\nexport const inject = ['subagents', 'subprocess']\nexport function apply() {}\nexport const Config = { marker: true }\n",
    )
    const missing = () => {
      const error = new Error('Cannot find package @deepseek-ai/dsh-subagent-acp')
      error.code = 'ERR_MODULE_NOT_FOUND'
      return error
    }
    const importWithBareFailure = (specifier) => {
      if (specifier === '@deepseek-ai/dsh-subagent-acp') throw missing()
      return import(specifier)
    }
    const fromProfileDir = await loadOfficialAcp({
      env: { DSH_PROFILE_DIR: profileDir },
      importModule: importWithBareFailure,
    })
    assert.equal(fromProfileDir.name, 'fake-acp')
    assert.equal(typeof fromProfileDir.apply, 'function')
    assert.deepEqual(fromProfileDir.inject, ['subagents', 'subprocess'])
    assert.deepEqual(fromProfileDir.Config, { marker: true })
    const fromHome = await loadOfficialAcp({ env: { DSH_HOME: dir }, importModule: importWithBareFailure })
    assert.equal(fromHome.name, 'fake-acp')

    // 非“模块不存在”的错误要原样抛出，不能偷偷回退掩盖官方包内部加载失败。
    await assert.rejects(
      () =>
        loadOfficialAcp({
          env: { DSH_PROFILE_DIR: profileDir },
          importModule: () => {
            const error = new Error('official package syntax error')
            error.code = 'ERR_INVALID_MODULE_SPECIFIER'
            throw error
          },
        }),
      /official package syntax error/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

check('Codex 图标为内嵌的官方 PNG（48×48）', () => {
  const iconMatch = client.match(/const CODEX_ICON_SRC = 'data:image\/png;base64,([A-Za-z0-9+/=]+)'/)
  assert.ok(iconMatch, 'CODEX_ICON_SRC 应为 PNG data URL')
  const bytes = Buffer.from(iconMatch[1], 'base64')
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  assert.equal(bytes.readUInt32BE(16), 48)
  assert.equal(bytes.readUInt32BE(20), 48)
  assert.ok(bytes.length < 8192)
  assert.deepEqual(bytes, readFileSync(join(root, 'assets', 'codex-icon.png')))
  assert.ok(readFileSync(join(root, 'assets', 'SOURCES.md'), 'utf8').includes('icon-codex-dark-color.png'))
  assert.ok(!client.includes('#0f766e'), '不应再保留旧的绿底终端图标')
})

check('Codex 原生二进制优先于 codex.js，子进程环境按入口设置', () => {
  const target = CODEX_PLATFORM_TARGETS[`${process.platform}-${process.arch}`]
  if (target === undefined) return
  const dir = mkdtempSync(join(tmpdir(), 'dsh-multi-codex-'))
  const savedPath = process.env.PATH
  const savedOverride = process.env.ANTIGRAVITY_CODEX
  const savedElectron = process.env.ELECTRON_RUN_AS_NODE
  try {
    const js = join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    mkdirSync(dirname(js), { recursive: true })
    writeFileSync(js, '// fake launcher\n')
    delete process.env.ANTIGRAVITY_CODEX
    process.env.PATH = dir
    let resolved = resolveCodexCommand()
    assert.ok(resolved !== null)
    assert.equal(resolved.command, process.execPath)
    assert.deepEqual(resolved.args, [js])

    const pkgDir = join(dir, 'node_modules', '@openai', 'codex', 'node_modules', target.packageName)
    const binary = join(pkgDir, 'vendor', target.triple, 'bin', target.executable)
    mkdirSync(dirname(binary), { recursive: true })
    writeFileSync(binary, '')
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: target.packageName, version: '0.0.0' }))
    resolved = resolveCodexCommand()
    assert.ok(resolved !== null)
    assert.equal(resolved.command, binary)
    assert.deepEqual(resolved.args, [])

    process.env.ELECTRON_RUN_AS_NODE = '1'
    assert.equal(buildChildEnv(resolved).ELECTRON_RUN_AS_NODE, undefined)
    assert.equal(buildChildEnv({ command: process.execPath, args: [js] }).ELECTRON_RUN_AS_NODE, '1')
  } finally {
    if (savedPath === undefined) delete process.env.PATH
    else process.env.PATH = savedPath
    if (savedOverride === undefined) delete process.env.ANTIGRAVITY_CODEX
    else process.env.ANTIGRAVITY_CODEX = savedOverride
    if (savedElectron === undefined) delete process.env.ELECTRON_RUN_AS_NODE
    else process.env.ELECTRON_RUN_AS_NODE = savedElectron
    rmSync(dir, { recursive: true, force: true })
  }
})

check('Claude 用量缓存校验：新鲜、过期、换号、窗口重置与 surface 标签', () => {
  const now = Date.UTC(2026, 11, 16, 12, 0, 0)
  const fresh = {
    fetchedAtMs: now - 60_000,
    accountUuid: 'acct-a',
    utilization: {
      limits: [
        { kind: 'session', percent: 20, resets_at: new Date(now + 3_600_000).toISOString() },
        {
          kind: 'weekly_scoped',
          percent: 15,
          scope: { surface: { display_name: 'Claude Code' } },
          resets_at: new Date(now + 86_400_000).toISOString(),
        },
      ],
    },
  }
  assert.equal(claudeUsageCacheProblem(fresh, { now, accountUuid: 'acct-a' }), null)
  assert.equal(claudeUsageCacheProblem(null), 'missing')
  assert.equal(claudeUsageCacheProblem({ ...fresh, fetchedAtMs: undefined }, { now }), 'missing-timestamp')
  assert.equal(claudeUsageCacheProblem({ ...fresh, fetchedAtMs: now - 25 * 3_600_000 }, { now }), 'expired')
  assert.equal(claudeUsageCacheProblem({ ...fresh, fetchedAtMs: now + 10 * 60_000 }, { now }), 'bad-timestamp')
  assert.equal(claudeUsageCacheProblem(fresh, { now, accountUuid: 'acct-b' }), 'account-changed')
  assert.equal(claudeUsageCacheProblem({ ...fresh, accountUuid: undefined }, { now, accountUuid: 'acct-b' }), null)
  assert.equal(
    claudeUsageCacheProblem(
      { ...fresh, utilization: { limits: [{ kind: 'session', percent: 20, resets_at: new Date(now - 1000).toISOString() }] } },
      { now },
    ),
    'windows-passed',
  )
  const normalized = normalizeClaudeCachedUsage(fresh)
  assert.equal(normalized.ok, true)
  assert.equal(normalized.groups[0].buckets[1].label, 'Claude Code · 周')
})

check('Codex 额度来源区分 DeepSeek、官方与第三方', () => {
  assert.equal(codexQuotaSource({ baseUrl: 'https://api.deepseek.com', requiresOpenaiAuth: false }), 'deepseek')
  assert.equal(codexQuotaSource({ baseUrl: '', requiresOpenaiAuth: true }), 'official')
  assert.equal(codexQuotaSource({ baseUrl: 'https://api.openai.com/v1', requiresOpenaiAuth: true }), 'official')
  assert.equal(codexQuotaSource({ baseUrl: 'https://openrouter.ai/api/v1', requiresOpenaiAuth: false }), 'third-party')
  assert.equal(codexQuotaSource({ baseUrl: 'https://openrouter.ai/api/v1', requiresOpenaiAuth: true }), 'official')
  assert.equal(isOfficialOpenAiBase('https://chatgpt.com'), true)
  assert.equal(isOfficialOpenAiBase('https://example.com'), false)
})

check('DeepSeek 余额不再声称 Codex / Claude 共享账户', () => {
  assert.ok(!client.includes('共用该账户'))
  assert.ok(!client.includes("'共享'"))
  assert.ok(client.includes("quota.provider || 'DeepSeek'"))
  const readme = readFileSync(join(root, 'README.md'), 'utf8')
  assert.ok(!readme.includes('共享余额'))
})

check('Codex app-server RPC 状态机：初始化错误、握手与额度响应', () => {
  const sent = []
  let final = null
  const send = (value) => {
    sent.push(value)
  }
  const finish = (value) => {
    final = value
  }
  handleCodexQuotaRpcMessage({ id: 1, error: { message: 'boom init' } }, { send, finish })
  assert.deepEqual(final, { ok: false, error: 'boom init' })
  assert.equal(sent.length, 0)

  final = null
  handleCodexQuotaRpcMessage({ id: 1, result: {} }, { send, finish })
  assert.equal(final, null)
  assert.equal(sent.length, 2)
  assert.equal(sent[0].method, 'initialized')
  assert.equal(sent[1].id, 2)
  assert.equal(sent[1].method, 'account/rateLimits/read')

  handleCodexQuotaRpcMessage({ method: 'account/rateLimits/updated', params: {} }, { send, finish })
  assert.equal(final, null)
  handleCodexQuotaRpcMessage({ id: 2, error: { message: 'authentication required' } }, { send, finish })
  assert.deepEqual(final, { ok: false, error: 'authentication required' })

  final = null
  const result = { rateLimits: { primary: { usedPercent: 25, windowDurationMins: 300 } } }
  handleCodexQuotaRpcMessage({ id: 2, result }, { send, finish })
  assert.deepEqual(final, { ok: true, result })
  const normalized = normalizeCodexRateLimits(final.result)
  assert.equal(normalized.ok, true)
  assert.equal(normalized.groups[0].buckets[0].label, '5h')
})

if (failures > 0) {
  console.log(`\n${failures} 项失败`)
  process.exit(1)
}
console.log('\n全部通过')
