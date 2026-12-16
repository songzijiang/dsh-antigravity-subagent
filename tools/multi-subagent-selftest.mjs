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
import { hintTextFor, promptPresetInfo, PROMPT_PRESETS } from '../lib/prompts.mjs'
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
  assert.equal(pkg.version, '0.3.1')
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

if (failures > 0) {
  console.log(`\n${failures} 项失败`)
  process.exit(1)
}
console.log('\n全部通过')
