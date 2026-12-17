/**
 * 对外名称与工具名。
 *
 * 设置文件、runtime 目录、日志、环境变量和 ACP provider ID 仍保留旧的
 * antigravity 前缀，避免破坏已有用户数据、历史会话和 profile 里的防闪窗覆写。
 */

export const PLUGIN_NAME = 'dsh-multi-subagent'
export const TOOL_NAME = 'ext_subagent'
export const STATUS_TOOL_NAME = 'ext_subagent_status'
/** 主 agent 用来回答子代理提问的宿主工具。 */
export const REPLY_TOOL_NAME = 'ext_subagent_reply'
/** 子代理问主 agent 的本地 MCP 端点（只在当前会话的 webServer 上注册）。 */
export const ASK_MCP_PATH = '/api/dsh-multi-subagent/mcp'
/** 子代理唯一能看到的 MCP 工具名。 */
export const ASK_TOOL_NAME = 'ask_main_agent'
export const LEGACY_TOOL_NAME = 'antigravity'
export const LEGACY_STATUS_TOOL_NAME = 'antigravity_status'
