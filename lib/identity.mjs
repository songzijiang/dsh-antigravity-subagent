/**
 * 对外名称与工具名。
 *
 * 设置文件、runtime 目录、日志、环境变量和 ACP provider ID 仍保留旧的
 * antigravity 前缀，避免破坏已有用户数据、历史会话和 profile 里的防闪窗覆写。
 */

export const PLUGIN_NAME = 'dsh-multi-subagent'
export const TOOL_NAME = 'ext_subagent'
export const STATUS_TOOL_NAME = 'ext_subagent_status'
export const LEGACY_TOOL_NAME = 'antigravity'
export const LEGACY_STATUS_TOOL_NAME = 'antigravity_status'
