# dsh-antigravity-subagent

把本机 Antigravity CLI（`agy acp`）接成 DSH 的 ACP 子代理。输入框工具行左侧一个图标，点开可以切**开关 / 权限 / 模型**，执行时按这三个值跑。

> 多引擎（新增）：设置面板最上方「引擎」可在 **AGY / Codex / Claude Code** 间切换。三种引擎共享同一个工具、开关、权限、调用倾向/自定义提示词、模型/思考强度控件和实时进度卡片；模型与思考强度按引擎分别记住（`model` 给 agy，`codexModel`/`codexEffort`、`claudeModel`/`claudeEffort` 给另两个引擎）。Codex / Claude Code 直接调用本机 CLI（`codex exec --json`、`claude -p --output-format stream-json`），不新增 npm 依赖；需要本机已登录并可从 PATH 找到对应 CLI（可用 `ANTIGRAVITY_CODEX` / `ANTIGRAVITY_CLAUDE` 覆盖入口）。权限设置映射：`allow` → Codex `--dangerously-bypass-approvals-and-sandbox` / Claude `bypassPermissions`（无确认执行，危险）；`reject` → Codex 只读沙箱 / Claude `dontAsk`。额度预检与红点只适用于 agy；Codex / Claude 不查额度、不阻断调用。它们在 `cordis.patch.yml` 里注册为独立 ACP provider（`antigravity-codex` / `antigravity-claude`），但对外仍是同一个 `antigravity` 工具与设置文件。

## 前置条件

- 已安装 Google Antigravity CLI（`agy`）并完成静默登录（本插件不处理认证流程）。
- 已安装 **Node.js 20+**，且 `node` 命令在系统 `PATH` 中可用（`node` 用于启动 `$DSH_HOME/antigravity-runtime/shim.mjs`）。
- **当前仅支持 Windows**：`agyExecutable()` 先按 `PATH` 解析 `agy`（安装脚本已把 `~/.gemini/bin` 或 `%LOCALAPPDATA%\agy\bin` 加进 PATH），找不到再回退到 `~/.gemini/bin/agy.exe`；也可用环境变量 `ANTIGRAVITY_AGY` 强制指定。
- DSH 宿主 profile 中需安装与宿主同版本的 `@deepseek-ai/dsh-subagent-acp`（支持 DSH `0.2.2-rc.5`–`0.3.x`，本插件 `engines.dsh` 范围 `>=0.2.2-rc.5 <0.4.0-0`）。

## 它做什么

- **ACP 子代理**：走官方 `@deepseek-ai/dsh-subagent-acp` provider，`args` 指向 `$DSH_HOME/antigravity-runtime/shim.mjs`（宿主启动时从 `lib/` 展开，见下方「运行时副本」），由 shim spawn 官方 `agy.exe acp`。Antigravity 子代理拥有自己的进程、会话、模型和工具。
- **分帧转码**：官方 provider 用 NDJSON 分帧，agy 只对 `Content-Length` 分帧有响应，shim 两侧各用各的格式逐条转发。
- **运行时配置**：`--model` 由 shim 按设置注入（仅允许 `[A-Za-z0-9._-]`）；`session/request_permission` 由 shim 按设置应答（`reject` 回 `cancelled`，`allow` 选第一个 `allow_once`/`allow_always`）。
- **会话粘滞与 `fresh`**：同一 DSH 会话里多次调用 `antigravity` 时，shim 会拦截 `session/new` 并优先用 `session/load` 续接该会话上一次的 agy 对话（`antigravity-sessions.json` 按 `sid` 记录，原子写），同时过滤 load 重放的历史 `session/update` 避免输出重复；做无关新任务时传 `fresh=true` 可跳过续接、开全新 agy 会话。
- **调用标题**：工具参数 `title` 必填，首选 ≤20 字任务短名（如「核对页码映射」），不带 `agy调用中：` 前缀、引号，也不照抄 prompt。DSH 的 `liveToolDetail` 会优先取 `title`，会话里那行状态显示为「正在调用agy子代理 · 核对页码映射」；`title` 缺失时才回退到 `prompt`。若模型仍沿用旧式带引号摘要，说明要求总长 ≤24 字、省略处写 `…` 并在末尾补后引号 `”`（如 `agy调用中：“核对报价…”`），避免被状态行 CSS 截掉结尾。
- **旧式标题展示兜底**：客户端只对 `data-process-activity="agySubagent"` 状态行文本做展示规整——旧式未闭合/超长的 `agy调用中：“…` 会收成首段 + `…”`（总长 ≤24 字）；新式短标题不含该前缀不受影响，也不改工具参数与会话记录。React 重渲染时由 MutationObserver 重新规整。
- **调用倾向**：设置面板的「调用倾向」是四档滑条（仅点名、保守、均衡默认、积极），右上角另有「自定义」胶囊。开关打开时注入给主模型的调用规则提示词按档位切换；`custom` 档用面板里手改的自定义提示词替代预设文案。已对话过的会话改档位或改自定义文案后，下一轮会带「【规则更新】…立即取代此前注入的同类规则」重新注入一条；改模型、权限、刷新模型列表不会重注。
- **实时进度日志**：agy 的 `agent_thought_chunk` / `tool_call` / 状态 / 用量 / 权限应答写成人类可读的 `$DSH_HOME/antigravity-live.log`（写盘前自动脱敏）。双向原始 ACP 报文日志 `antigravity-acp.log` 默认关闭，仅在排障开启 `acpLog` 或 `ANTIGRAVITY_ACP_LOG=1` 时经同样脱敏规则落盘。
- **后台进度查询**：`antigravity_status` 工具让主会话在后台运行期间查看进度——运行表提供标题与时长，实时日志按各运行启动时的偏移切段，列出工具次数、用量与最近若干行事件。只读，不打断运行（见下方「查看后台任务进度」）。
- **额度监控**：以本机登录身份跑 `agy -p "/quota" --output-format json` 读官方剩余额度（Gemini / Claude 两组，各含周额度与 5 小时额度）。输入框图标的状态点按当前模型所属组显示绿/黄/红/灰；打开设置、由关调到开、子代理运行前后都会检查。红点时 `antigravity` 工具直接拦下、不启动 agy，并把「额度不足」交回主会话。
- **失败处理（不自动起本地子代理）**：
  - 等结果模式：不启动本地子代理，工具返回 `ok: false` 与 `kind: 'handoff'`，把失败原因交回主会话直接接手，前端卡片标为「已交回主会话（未完成）」。
  - 转后台模式：启动前失败同样交回主会话；已启动后若运行失败，由宿主通过完成通知把诊断送回父会话，不再重复启动本地子代理。
  - 用户主动取消（`stopReason: 'aborted'` 或信号中止）返回「已取消」，不会催主会话重做。

## 不做什么

- 不碰 Antigravity 的认证：不调 `authenticate`、不读写凭据、不导出 token。能否建会话完全取决于 agy 自身的静默登录。
- 不改 `agy` 二进制、不用它的内部接口（如 `language_server.exe`）、不做模型中转；额度只通过公开的 `agy -p "/quota"` 读取，不直接调 Google 内部接口、不读写 token。
- 不改 `~/.gemini` 下任何文件。

## 聊天界面的「agy 分类」自动补丁

DSH 的进程组标题按工具名分类，`antigravity` 默认落到通用「已调用工具」。插件每次加载时自动检查当前 DSH 的 `app.asar`：

- 已包含 `agySubagent` 分类 → 跳过；
- 未打补丁且锚点全部匹配 → 按版本备份原包后原地写入（DSH 运行中即可完成，无需重启），补上「正在调用agy子代理 / 准备调用agy子代理 / 已调用agy子代理」与对应英文文案、子代理图标；
- DSH 升级导致锚点不匹配 → 只记日志跳过，不改安装包，等插件新版本适配。

备份名 `app.asar.bak-before-agy-<DSH 版本>`，日志看 `$DSH_HOME/antigravity-subagent.log` 里的 `agy 分组补丁` 行。手动命令：`node tools/patch-agy-category.mjs --status`、`--apply`、`--revert`；`tools/apply-agy-category.cmd` 是关闭 DSH 再应用并重启的旧式入口。修改 `lib/agy-category.mjs` 后重跑 `node tools/agy-category-selftest.mjs`（可传入 `app.asar` 或在 `app.asar.bak-before-agy-*` 备份上做副本集成测试）。

## 运行控制

- 输入框面板打开时每 2 秒拉取 `GET /api/dsh-antigravity-subagent/runs?sid=<会话 id>`，列出当前会话运行中的子代理（每条包含 `id` / `name` / `startedAt` / `sid` / `callId`）；面板点「终止」按 `id` 终止，工具卡片点「终止」按本次工具调用的 `callId` 精准终止，避免多会话并发误杀。被终止的运行不会触发交回重做。
- `GET /api/dsh-antigravity-subagent/events?limit=<n>` 返回实时进度日志的尾部若干行（默认 200、上限 1000），供面板或脚本读取。
- 直接读文件：`Get-Content "$env:USERPROFILE\.dsh\antigravity-live.log" -Wait -Tail 50`。等结果运行期间主会话发不出新命令，用另一个终端窗口看。
- DSH 关闭 / 插件卸载时，宿主 dispose 所有运行；shim 退出时强制终止它 spawn 的 agy 子进程，避免孤儿进程。
- DSH 重启会销毁旧 activation（external ACP 子代理没有持久会话），重启前应让运行中的任务跑完。

## 额度监控

状态点（输入框图标旁）只跟当前模型所属的额度组走：

| 状态 | 条件 |
|---|---|
| 灰 | 插件关闭（完全不查询），或额度未知（agy 查询失败） |
| 绿 | 周额度 ≥ 5% 且 5 小时额度 ≥ 20% |
| 黄 | 周额度 < 5% 或 5 小时额度 < 20% |
| 红 | 周额度 < 2% 或 5 小时额度 < 5% |

- 分组：`gemini-*`、`gemini-pro-orchestrator*` 以及 `follow` 用 Gemini 组；`claude-*` 用 Claude 组。
- 检查时机：手动点「刷新」（强制查询）、打开设置面板（10 分钟缓存）、切换开关（10 分钟缓存）、`antigravity` 运行前（宿主侧 30 秒缓存判断）、运行结束后（宿主异步强制刷新，前端延迟读缓存更新状态点）。
- 10 分钟缓存以「最近一次成功查询」为起点，运行前后的查询也算在内：运行结束查完后 10 分钟内打开设置就直接用结果，不再起 agy。
- 插件关闭时任何入口都不查询，状态点固定灰。
- 红点：`antigravity` 调用在启动 agy 之前返回「额度不足」，不启动子进程，任务交回主会话。
- 查询失败时保留上一次成功结果并标注 stale，面板不会闪成「未知」；状态点继续按旧值显示。
- 设置面板里同时列出两组额度与各自状态点，当前模型所在组高亮，周额度重置时间以小字显示，旁边有「刷新」按钮，底部显示「最近刷新 HH:MM」。
- 运行结束后由宿主异步刷新额度，前端延迟读缓存更新状态点，不阻塞主进程、也不重复起 agy。
- 接口：`GET /api/dsh-antigravity-subagent/quota?sid=<会话 id>`（默认 10 分钟缓存）、`&cacheOnly=1`（只读内存缓存，不查询）、`&maxAge=<毫秒>`（自定义缓存）、`&force=1`（强制刷新）。

## 设置

`$DSH_HOME/antigravity-subagent.json`（默认 `~/.dsh/antigravity-subagent.json`）：

| 字段 | 默认 | 含义 |
|---|---|---|
| `enabled` | `false` | **同时决定工具披露**：关闭时 `antigravity` 不进模型上下文（会话里看不到这个工具），若凭历史硬调则被 guard 拦下并交回主会话；打开时按会话注入工具，并在下一步追加一条「子代理已就绪」提示 |
| `permission` | `allow` | shim 应答权限请求的策略；`allow` 下 agy 可在无确认情况下执行命令与写文件 |
| `model` | `follow` | 具体 model id（仅允许 `[A-Za-z0-9._-]`），`follow` 表示不传 `--model` |
| `liveLog` | `true` | 是否写 `antigravity-live.log`（人类可读的实时进度）；`false` 关闭 |
| `acpLog` | `false` | 是否写脱敏后的 `antigravity-acp.log` 双向诊断报文；也可设 `ANTIGRAVITY_ACP_LOG=1` 临时开启 |
| `promptPreset` | `balanced` | 「agy 调用倾向」挡位：`passive` / `cautious` / `balanced` / `proactive` / `custom`；缺省或非法值回退 `balanced` |
| `customPrompt` | `""` | 自定义挡位的手动提示词（≤ 2000 字符，统一换行并 trim）；`promptPreset: "custom"` 且文本为空时回退 `balanced` |
| `models` | 内置 20 项 | 弹层下拉用，来源 `agy models`（可点"从 agy 刷新"更新） |

等结果还是转后台没有全局开关：默认等结果（PTC 脚本内调用始终等结果）；传 `background=true`、同会话已有任务在跑（锁内占位判定，同轮多调用不会漏判）、或 prompt 开头有明确后台指令句式（如“放到后台跑”“不用等结果”“先跑着”）时才转后台，结果以完成通知送达。正文中普通出现“并行”“异步”“后台管理”等词不会误触发转后台。

关闭后模型凭历史硬调：普通会话由官方工具管线拦下，模型看到一句可读的「未开启」；PTC 会话里工具已从 `tools` 对象移除，脚本调用会直接抛 `TypeError`（框架行为，到不了 guard），此时靠 DSH 自动追加的工具移除提示纠偏。

界面上"模型"和"思考强度"是两个下拉，但底层只有一个 model id：agy 的强度就是模型的
后缀（`gemini-4-neon-high`），所以选模型后强度下拉只列该模型真实存在的变体，
Orchestrator 这类没有变体的模型强度下拉置灰。

面板控件：权限是「拒绝 / 允许」双段切换；模型与思考强度是统一的自定义下拉（portal 浮层、按可用空间上下翻转、支持方向键/Enter/Esc，不再用系统原生 select）；调用倾向是四档 `<input type="range">` 滑条，拖动时本地预览、松手才提交一次设置，也可点下方短标签直接切档；「自定义」胶囊进入/退回自定义档。控件样式通过 `document.head` 里幂等的 `<style id="agy-panel-style">` 注入，跟随 DSH 主题 token（深浅色）。

滑条下方的「注入的提示词」折叠框：预设四档展开后是只读文本（可选中复制，不能改）；`custom` 档展开后是可编辑 textarea + 保存按钮。默认只有 `custom` 档展开，其余档位默认收起；切换档位或关闭重开会回到对应默认。折叠状态只影响查看，不影响已保存的草稿。

作用域：全局一份 + 每会话副本。会话首次读取状态时固定一份副本，之后别的会话改设置不影响它；新会话取最新的全局值。

### 调用倾向

- 四档预设的完整提示词在 `lib/prompts.mjs`；`balanced` 与旧版写死的 `HINT_TEXT` 逐字一致，默认行为不变。预设文案通过 `GET /state` 的 `promptPresets` 下发给面板，前端不另存一份。
- 面板选「自定义」时：若已保存过自定义文案，直接回显并切换到 `custom`；首次使用则把当前档位文案预填进编辑框，点「保存」或按 Ctrl/Cmd+Enter 才生效。编辑框有字数计数（上限 2000，超长标红并禁用保存）、「填入默认」填入均衡档文案；关闭面板会丢弃未保存草稿。切去别的档再切回 `custom`，之前保存的自定义文案仍在。
- 注入对账：`gate.mjs` 记下每个会话上次真正注入的提示词正文 `injectedText`，与当前设置解析出的正文比较；已注入过且正文变了才重注（带「规则更新」头），改了又改回去且还没发消息则不重注。开关关闭、本轮消息为空或已取消时不消费这次待注入标记。
- 作用域沿用会话副本：带 `sid` 的修改写全局并只更新该会话快照，下一轮只有该会话重注；不带 `sid` 的全局修改会清空会话快照，各在线会话各自对账决定是否重注；新会话继承最新全局值。`settings.mjs` 不 import `prompts.mjs`，避免复制到 `antigravity-runtime` 的 shim 运行时缺模块。

## 实时进度日志

`$DSH_HOME/antigravity-live.log`，一行一条，格式 `HH:MM:SS [标签] 内容`：

```
21:12:04 [启动] agy pid=23184 model=gemini-4-neon-high permission=allow
21:12:06 [思考] 两份 PDF 的页码映射存在冲突，先核对页码域……
21:12:08 [工具] run_command: python -c "import pypdf; ..."
21:12:09 [状态] run_command → completed
21:12:09 [权限] run_command allow → selected
21:12:11 [用量] 57747 / 1048576
```

- 数据源是 agy 推出、shim 转发的 `session/update`，只旁路复制，不改变转发内容，不产生额外模型调用。
- 单行上限 2000 字符，超长截断；`api_key=` / `"token": "..."` / `Bearer <tok>` / `--token <val>` 等凭据模式打码为 `****`。
- 最终回复不单独记：它会作为工具结果整段展示，逐字记录只会碎成一段段。
- 超过 2MB 滚动，保留尾部 1MB。
- 写失败（目录不可写、磁盘满）即静默停写，不影响协议转发，也不影响运行结果。
- 每次运行共享同一个文件，用 `[启动]` 行与 pid 区分。

等结果运行时，对话窗口里的 `antigravity` 工具卡片在启动 1.2 秒后首次从 `/events` 拉取最近 400 行
（截到最后一条 `[启动]` 起），之后每 1 秒增量拉取（最多保留 600 行），思考 / 工具 / 状态 / 权限 / 续接 / 用量按标签着色，可折叠查看并在卡片内直接按 `callId` 终止本次运行。
这些内容只渲染在卡片里，不进工具结果、不进模型上下文；转后台运行时卡片在首次拉取前就进入结果态，因此不会显示实时过程——
要在这时看进度，用下面的 `antigravity_status`。

## 查看后台任务进度（antigravity_status）

`background=true` 的运行只回一句「已启动」，结果等宿主完成通知。在通知到达之前，主会话可以用
`antigravity_status` 看它跑到哪了：

| 参数 | 说明 |
|---|---|
| `run` | 可选。运行 id、标题、名字或 prompt 开头的片段；省略则列出当前运行 |
| `lines` | 可选。每个运行返回最近多少行事件，默认 60、上限 300（多个运行时按总数 400 行摊薄） |

返回每次运行的标题、已跑时长、工具调用次数、用量，以及最近若干行实时事件（思考 / 工具 / 状态 / 权限 / 用量）。

- **只读**：不启动、不终止、不改设置。调用它不会影响 agy 正在做的事。
- 归属用「启动时记下的日志偏移」切段：几个运行并发写同一个 `antigravity-live.log` 时，
  各自只看到自己那一段，不会把别人的工具调用算到自己头上。
- 本会话有运行就只列本会话的；本会话没在跑时列出其它会话的运行并标注会话前缀，不会冒充本会话。
- 日志滚动重写会让偏移失效，届时回退到尾部并在结果里标注「日志已滚动」。
- 主会话真正卡在等结果（`blocking`）时发不出新命令，那种情况下该工具用不上——它是给后台运行准备的。

## 运行时副本

provider 的 `args` 不写死插件目录：`cordis.patch.yml` 里用 `!!js` 在激活时读
`process.env.DSH_HOME`（未设置则回退到 `~/.dsh`），指向 `$DSH_HOME/antigravity-runtime/shim.mjs`。
宿主半边 `apply` 时把 `lib/shim.mjs`、`lib/settings.mjs`、`lib/live-log.mjs` 展开到该目录（内容相同则跳过），
所以 link 安装、npm 安装、插件目录搬家都不影响 provider 找到 shim。

卸载插件后这个目录不会自动删除，手动删掉即可。

## 安装

先满足上述[前置条件](#前置条件)，并确保当前 DSH profile 已安装与宿主同版本的 `@deepseek-ai/dsh-subagent-acp`（支持 DSH `0.2.2-rc.5`–`0.3.x`，本插件 `engines.dsh` 范围 `>=0.2.2-rc.5 <0.4.0-0`）。

**方式一：从 npm 安装（推荐）**

- **桌面版（desktop profile）**：桌面版 profile 由 Electron 独占管理（命令行 `dsh plugin --profile desktop` 会被拒绝）。在 DSH 插件页直接安装 `dsh-antigravity-subagent`，或在 DSH 中执行：

  ```text
  plugin_manager(action="install_bundle", target="dsh-antigravity-subagent")
  ```

- **非桌面 profile（命令行）**：

  ```bash
  dsh plugin --profile <name> add dsh-antigravity-subagent
  ```

如需锁定版本，把包名写成 `dsh-antigravity-subagent@<版本>` 即可。

**方式二：本地源码安装（开发调试）**

```bash
git clone https://github.com/songzijiang/dsh-antigravity-subagent.git
```

在 DSH 桌面版中执行（非桌面 profile 可用 `dsh plugin --profile <name> add link:<克隆目录的绝对路径>`）：

```text
plugin_manager(action="install_bundle", target="link:<克隆目录的绝对路径>")
```

**方式三：手动配置 profile**

1. 在 profile 的 `package.json` 依赖中加入 `dsh-antigravity-subagent` 以及与宿主同版本的 `@deepseek-ai/dsh-subagent-acp`（本地开发用 `link:` 协议指向本项目目录）。
2. 在 `dsh.profile.bundles` 里加入 `dsh-antigravity-subagent`。

安装完成后重启 DSH（新模块需要新进程）。

## 已知限制

- 默认支持同一 DSH 会话通过 `session/load` 续接上一轮 agy 对话（传 `fresh=true` 可开新会话）；但单次运行进行中不能中途追加消息（ACP 外部子代理的固有语义）。
- `/events` 接口在宿主进程里，改动后要重启 DSH 才生效；shim 侧的日志写入下次运行即生效。
- 日志内容取决于 agy 实际发出的报文，它没有推送的内部步骤看不到。
- `conversation.input.left` 插槽里拿不到会话 id 时，图标改的是全局默认值，并会清空已缓存的会话快照，各会话下次读取状态时按新的全局值重建。
- Windows 上 agy 的终端沙箱不可用（或受限于系统版本），`allow` 模式下子代理的写/执行没有沙箱兜底。

## 实测记录（2026-12-02）

- `agy acp` 用 **Content-Length** 分帧；官方 provider 用 NDJSON，所以必须有 shim 转码。
- `agy --model X acp` 接受全局 flag，放在子命令前有效。
- 静默登录可用：`session/new` 直接成功，不需要 `authenticate`。
- `permission: reject` 确实挡住写入：agy 发出 `session/request_permission`（`allow_once`/`reject_once`），shim 回 `cancelled`，工具调用变 `failed`，目标文件未生成。
- **但 agy 在写被拒后仍会回复"正在创建文件…"这类乐观措辞**，且 `end_turn` 时 provider 不带权限诊断。工具结果里会附一句提示，判断以实际文件为准。
- 空输出（`stopReason: completed` 但没有任何文字）按失败处理：等结果时返回 `ok: false` 交回主会话，后台运行时由宿主完成通知送达父会话，不再自动回退本地子代理。
