/**
 * 加载官方 @deepseek-ai/dsh-subagent-acp 的模块命名空间。
 *
 * 正常情况（npm 安装，profile 的依赖表里有官方包）直接 import 即可。
 * 但用 `link:` 调试本仓库时，仓库自身没有 node_modules，DSH 的依赖收集不会给
 * 链接目录登记官方包，bare import 会失败。这时改用 DSH profile 的 package.json
 * 作锚点解析同一份已安装依赖；profile 目录来自 DSH_PROFILE_DIR / DSH_HOME。
 */

import { createRequire } from 'node:module'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const ACP_PACKAGE = '@deepseek-ai/dsh-subagent-acp'

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : ''
}

/** 优先当前 profile，其次 $DSH_HOME/profiles 下的其他 profile。 */
function profileAnchors(env) {
  const anchors = []
  const seen = new Set()
  const add = (anchor) => {
    if (anchor === '' || seen.has(anchor)) return
    seen.add(anchor)
    anchors.push(anchor)
  }
  const explicitDir = nonEmpty(env.DSH_PROFILE_DIR)
  if (explicitDir !== '') add(join(explicitDir, 'package.json'))
  const rawHome = nonEmpty(env.DSH_HOME)
  const home = rawHome !== '' ? rawHome : join(homedir(), '.dsh')
  const profileName = nonEmpty(env.DSH_PROFILE)
  if (profileName !== '') add(join(home, 'profiles', profileName, 'package.json'))
  try {
    for (const entry of readdirSync(join(home, 'profiles'), { withFileTypes: true })) {
      if (entry.isDirectory()) add(join(home, 'profiles', entry.name, 'package.json'))
    }
  } catch {
    /* 没有 profiles 目录时只试显式给出的入口 */
  }
  return anchors
}

/**
 * 先正常 import；只有找不到模块时才回退从 DSH profile 解析。
 * 其他加载错误（例如官方包内部坏掉）原样抛出，不掩盖根因。
 */
export async function loadOfficialAcp({ env = process.env, importModule = (specifier) => import(specifier) } = {}) {
  try {
    return await importModule(ACP_PACKAGE)
  } catch (error) {
    const code = error?.code
    if (code !== 'ERR_MODULE_NOT_FOUND' && code !== 'MODULE_NOT_FOUND') throw error
  }
  for (const anchor of profileAnchors(env)) {
    if (!existsSync(anchor)) continue
    try {
      const resolved = createRequire(anchor).resolve(ACP_PACKAGE)
      return await importModule(pathToFileURL(resolved).href)
    } catch {
      /* 这个 profile 没有可用的官方包，继续试下一个 */
    }
  }
  throw new Error(
    `dsh-multi-subagent: 无法加载 ${ACP_PACKAGE}。请确认当前 DSH profile 已安装该依赖（或在 link 的本仓库安装依赖）后重启 DSH。`,
  )
}
