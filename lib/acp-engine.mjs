/**
 * 包内 ACP 子路径入口（dsh-multi-subagent/acp-antigravity|codex|claude）。
 *
 * 三个子路径复用这份模块：具名透传官方 @deepseek-ai/dsh-subagent-acp 的导出，
 * 各自的显示名来自 locale/acp-<engine>/ 的 meta。
 * 加载走 acp-loader.mjs：npm 安装直接 import，link 安装则回退从 DSH profile 解析官方包。
 * 不要把 default export 带进来：Cordis loader 依赖具名导出判断插件形态。
 */
import { loadOfficialAcp } from './acp-loader.mjs'

const acp = await loadOfficialAcp()

export const name = acp.name
export const inject = acp.inject
export const apply = acp.apply
export const Config = acp.Config
