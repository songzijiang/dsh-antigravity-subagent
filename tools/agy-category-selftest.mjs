/**
 * agy-category 自测。
 *   node tools/agy-category-selftest.mjs            纯文本逻辑（不需要 DSH 安装包）
 *   node tools/agy-category-selftest.mjs <app.asar> 额外在临时副本上测检测/应用/幂等/回退
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  RULES, LEGACY_RULES, MARKER, LEGACY_MARKER, patchedText, restoreLegacyText,
  inspectAgyCategory, applyAgyCategoryInPlace, revertAgyCategoryInPlace, ensureAgyCategory,
} from '../lib/agy-category.mjs'

// Electron-as-Node 会把 .asar 路径当虚拟目录；测试自己复制/清理副本时直接按真实文件走。
if (typeof process.noAsar !== 'undefined') process.noAsar = true

// 1) 未打补丁的合成 bundle：所有锚点都在 → 可以打补丁，且每条规则的新文本出现
const unpatched = RULES.map(r => `x${r.from}y`).join('\n')
const patched = patchedText(unpatched)
assert.ok(patched.includes(MARKER))
assert.ok(!patched.includes(LEGACY_MARKER))
for (const rule of RULES) assert.ok(patched.includes(rule.to), 'missing ' + rule.name)
assert.ok(!patched.includes('agy子代理'), '旧文案不应出现在新补丁中')
assert.ok(!patched.includes('agySubagent'), '旧分类键不应出现在新补丁中')

// 1b) 旧版补丁 → 还原原始 bundle → 重新打新补丁
const legacyPatched = LEGACY_RULES.reduce((text, rule) => text.replace(rule.from, rule.to), unpatched)
assert.ok(legacyPatched.includes(LEGACY_MARKER))
const restored = restoreLegacyText(legacyPatched)
assert.equal(restored, unpatched)
const migrated = patchedText(restored)
assert.ok(migrated.includes(MARKER) && !migrated.includes(LEGACY_MARKER))
assert.ok(migrated.includes('正在调用外部子代理') && migrated.includes('ext_subagent'))

// 2) 缺一条锚点 → 抛错（不匹配的旧 DSH 不会被半写）
const broken = RULES.slice(0, -1).map(r => r.from).join('\n')
assert.throws(() => patchedText(broken), /锚点不匹配/)
// 一条锚点出现两次 → 同样拒绝
const duplicate = unpatched + '\n' + RULES[0].from
assert.throws(() => patchedText(duplicate), /锚点不匹配/)

console.log('pure agy-category selftest: ok')

// 3) 可选：真实 asar 的副本集成测试
const source = process.argv[2]
if (!source) process.exit(0)
assert.ok(fs.existsSync(source), 'asar 不存在: ' + source)
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-category-test-'))
const copy = path.join(work, 'app.asar')
try {
  fs.copyFileSync(source, copy)
  const initial = inspectAgyCategory(copy)
  assert.ok(initial.state === 'compatible' || initial.state === 'patched' || initial.state === 'legacy', 'unexpected state: ' + initial.state)
  if (initial.state === 'legacy') {
    const migrated = applyAgyCategoryInPlace(copy, { stageDir: work })
    assert.equal(migrated.status, 'applied')
    assert.equal(migrated.migrated, true)
    assert.equal(inspectAgyCategory(copy).state, 'patched')
    const again = applyAgyCategoryInPlace(copy, { stageDir: work })
    assert.equal(again.status, 'already-patched')
    console.log('asar copy integration (legacy → generic): ok')
  } else if (initial.state === 'compatible') {
    const first = applyAgyCategoryInPlace(copy, { stageDir: work })
    assert.equal(first.status, 'applied')
    assert.equal(inspectAgyCategory(copy).state, 'patched')
    const second = applyAgyCategoryInPlace(copy, { stageDir: work })
    assert.equal(second.status, 'already-patched')
    assert.ok(fs.existsSync(path.join(work, `app.asar.bak-before-agy-${initial.version}`)) || fs.existsSync(first.backup), 'backup missing')
    const rev = revertAgyCategoryInPlace(copy, { stageDir: work })
    assert.equal(rev.status, 'reverted')
    assert.equal(inspectAgyCategory(copy).state, 'compatible')

    // ensureAgyCategory 是插件加载时调用的入口：第一次 applied，第二次 already-patched，再次 revert 复原
    const logs = []
    const log = { info: m => logs.push('info ' + m), warn: m => logs.push('warn ' + m) }
    const ensured = ensureAgyCategory({ asarPath: copy, stageDir: work, log })
    assert.equal(ensured.status, 'applied')
    const skipped = ensureAgyCategory({ asarPath: copy, stageDir: work, log })
    assert.equal(skipped.status, 'already-patched')
    assert.ok(logs.some(m => m.startsWith('info ') && m.includes('已自动应用')))
    assert.ok(logs.some(m => m.startsWith('info ') && m.includes('已是修改版')))
    assert.equal(revertAgyCategoryInPlace(copy, { stageDir: work }).status, 'reverted')
    console.log('asar copy integration (apply/idempotent/revert/ensure): ok')
  } else {
    console.log('asar copy is already patched; skipped apply/revert integration')
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
