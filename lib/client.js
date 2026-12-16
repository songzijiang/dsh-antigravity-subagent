/**
 * 输入框工具行左侧的多引擎子代理控件。
 *
 * 设置：
 *   启用     关掉后外部子代理工具退出本会话的模型上下文；误调由 guard 拦下并交回主会话接手
 *   权限     reject / allow，决定 shim 如何应答 agy 的 session/request_permission
 *   模型     基础模型（Gemini 4 Neon / Carbon / Hydrogen、Orchestrator、Claude…）
 *   思考强度 该基础模型自带的强度变体（低/中/高/极高）
 *   调用倾向 四档预设 + 自定义，决定开关打开时注入给主模型的调用规则提示词
 *
 * 模型与强度在 agy 里本来就是同一个维度：`gemini-4-neon-high` 这类 id 已经带强度。
 * 所以界面上拆成两个下拉，底层只发一个真实存在的 model id，避免 `--effort` 与
 * 模型后缀互相打架。
 *
 * 数据面：GET/POST /api/dsh-multi-subagent/state（宿主半边提供）。
 */

window.__ModuleLoader__.load({
  id: 'dsh-multi-subagent',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    let ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch {
      ReactDOM = null
    }
    const STATE_URL = '/api/dsh-multi-subagent/state'
    const RUNS_URL = '/api/dsh-multi-subagent/runs'
    const EVENTS_URL = '/api/dsh-multi-subagent/events'
    const QUOTA_URL = '/api/dsh-multi-subagent/quota'
    const MODELS_URL = '/api/dsh-multi-subagent/models'

    /** 三个引擎各自的内联图标（data URL），零外部请求、随 engine 状态即时切换。 */
    const svgDataUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    // Codex 官方桌面应用图标（icon-codex-dark-color.png，裁剪到 48×48，来源见 assets/SOURCES.md）。
    // 商标与版权归 OpenAI，仅用于标识本机 Codex CLI 引擎，不代表官方背书。
    const CODEX_ICON_SRC = 'data:image/png;base64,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'
    const CLAUDE_ICON_SRC = svgDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="6" fill="#d97757"/><g fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round"><path d="M12 5.2v13.6M5.2 12h13.6M7.2 7.2l9.6 9.6M16.8 7.2l-9.6 9.6"/></g><circle cx="12" cy="12" r="2.1" fill="#fff"/></svg>',
    )
    const iconSrcForEngine = (id) => (id === 'codex' ? CODEX_ICON_SRC : id === 'claude' ? CLAUDE_ICON_SRC : null)

    /** 运行中卡片的实时拉取节奏：先等一会，转后台模式工具立即返回，不会停在这里。 */
    const LIVE_START_DELAY_MS = 1200
    const LIVE_POLL_MS = 1000
    const LIVE_INITIAL_ROWS = 400
    const LIVE_MAX_ROWS = 600
    const LIVE_ROW_CHARS = 400
    /** 卡片内滚动区：滚动条平时透明，悬停才显形，避免和主对话区那条叠在一起。 */
    const LIVE_SCROLL_CLASS = 'agy-live-scroll'
    const LIVE_SCROLL_STYLE = [
      `.${LIVE_SCROLL_CLASS} { scrollbar-width: thin; scrollbar-color: transparent transparent; }`,
      `.${LIVE_SCROLL_CLASS}:hover { scrollbar-color: var(--dsw-alias-scrollbar-hover-l1) transparent; }`,
      `.${LIVE_SCROLL_CLASS}::-webkit-scrollbar { width: 4px; height: 4px; }`,
      `.${LIVE_SCROLL_CLASS}::-webkit-scrollbar-track { background: transparent; }`,
      `.${LIVE_SCROLL_CLASS}::-webkit-scrollbar-thumb { background: transparent; border-radius: 2px; }`,
      `.${LIVE_SCROLL_CLASS}:hover::-webkit-scrollbar-thumb { background: var(--dsw-alias-scrollbar-hover-l1); }`,
      '@keyframes agy-stat-in { from { opacity: 0; transform: translateY(2px); } to { opacity: 1; transform: none; } }',
      '.agy-stat { animation: agy-stat-in 220ms ease-out; }',
      '.agy-row:hover { background: var(--dsw-alias-interactive-bg-hover); }',
      '.agy-row:focus-visible { outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }',
    ].join('\n')

    const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max']
    const EFFORT_LABEL = {
      minimal: '极低 (minimal)',
      low: '低 (low)',
      medium: '中 (medium)',
      high: '高 (high)',
      xhigh: '极高 (xhigh)',
      max: '最高 (max)',
    }
    const SUFFIX_RE = /^(.*)-(xhigh|high|medium|low)$/
    const SLIDER_PRESET_IDS = ['passive', 'cautious', 'balanced', 'proactive']
    const SLIDER_SHORT_LABEL = { passive: '仅点名', cautious: '保守', balanced: '均衡', proactive: '积极' }
    const ENGINE_TITLES = { antigravity: 'Antigravity', codex: 'Codex', claude: 'Claude Code' }
    const FALLBACK_ENGINES = [
      { id: 'antigravity', label: 'AGY', title: 'Antigravity', short: 'agy', description: 'Antigravity CLI（agy）', effortOptions: [{ value: 'follow', label: '跟随引擎默认' }] },
      {
        id: 'codex',
        label: 'Codex',
        title: 'Codex',
        short: 'codex',
        description: 'OpenAI Codex CLI',
        effortOptions: [
          { value: 'follow', label: '跟随引擎默认' },
          { value: 'minimal', label: '极低 (minimal)' },
          { value: 'low', label: '低 (low)' },
          { value: 'medium', label: '中 (medium)' },
          { value: 'high', label: '高 (high)' },
          { value: 'xhigh', label: '极高 (xhigh)' },
          { value: 'max', label: '最高 (max)' },
        ],
      },
      {
        id: 'claude',
        label: 'Claude',
        title: 'Claude Code',
        short: 'claude',
        description: 'Claude Code CLI',
        effortOptions: [
          { value: 'follow', label: '跟随引擎默认' },
          { value: 'low', label: '低 (low)' },
          { value: 'medium', label: '中 (medium)' },
          { value: 'high', label: '高 (high)' },
          { value: 'xhigh', label: '极高 (xhigh)' },
          { value: 'max', label: '最高 (max)' },
        ],
      },
    ]
    const PANEL_STYLE_ID = 'agy-panel-style'
    const PANEL_CSS = [
      '.agy-select-btn { transition: background 120ms ease, border-color 120ms ease, box-shadow 120ms ease; }',
      '.agy-select-btn:not(:disabled):hover { background-color: var(--dsw-alias-interactive-bg-hover) !important; border-color: var(--dsw-alias-border-l2, rgba(255,255,255,.18)) !important; }',
      '.agy-select-btn[aria-expanded="true"], .agy-select-btn:focus-visible { border-color: var(--dsw-alias-brand-primary) !important; box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent) !important; outline: none !important; }',
      '.agy-ctrl-btn { transition: background 120ms ease, border-color 120ms ease, color 120ms ease; }',
      '.agy-ctrl-btn:hover:not(:disabled):not(.agy-save-btn) { background-color: var(--dsw-alias-interactive-bg-hover) !important; border-color: var(--dsw-alias-border-l2, rgba(255,255,255,.18)) !important; }',
      '.agy-ctrl-btn:focus-visible, .agy-textarea:focus-visible { outline: none; border-color: var(--dsw-alias-brand-primary) !important; box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent); }',
      '.agy-seg-btn { transition: background 120ms ease, color 120ms ease, border-color 120ms ease; }',
      '.agy-seg-btn:not([aria-checked="true"]):hover { background-color: var(--dsw-alias-interactive-bg-hover) !important; color: var(--dsw-alias-label-primary) !important; }',
      '.agy-seg-btn:focus-visible { outline: 1.5px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }',
      '.agy-stop-label { transition: color 120ms ease; }',
      '.agy-stop-label:hover:not(:disabled) { color: var(--dsw-alias-label-primary) !important; }',
      '.agy-stop-label:focus-visible { outline: 1.5px solid var(--dsw-alias-brand-primary); outline-offset: 1px; border-radius: 4px; }',
      '.agy-custom-pill { transition: background 120ms ease, border-color 120ms ease, color 120ms ease; }',
      '.agy-custom-pill[aria-pressed="false"]:not(:disabled):hover { background-color: var(--dsw-alias-interactive-bg-hover) !important; border-color: var(--dsw-alias-border-l2, rgba(255,255,255,.18)) !important; color: var(--dsw-alias-label-primary) !important; }',
      '.agy-custom-pill:focus-visible { outline: 1.5px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }',
      '.agy-range { -webkit-appearance: none; appearance: none; position: relative; z-index: 2; width: 100%; height: 24px; margin: 0; background: transparent; cursor: pointer; }',
      '.agy-range:disabled { cursor: not-allowed; }',
      '.agy-range:focus { outline: none; }',
      '.agy-range::-webkit-slider-runnable-track { height: 4px; background: transparent; border: none; }',
      '.agy-range::-moz-range-track { height: 4px; background: transparent; border: none; }',
      '.agy-range::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 14px; height: 14px; box-sizing: border-box; margin-top: -5px; border-radius: 50%; background: var(--dsw-alias-bg-layer-2, #2c2c2e); border: 2px solid var(--dsw-alias-brand-primary); box-shadow: 0 1px 3px rgba(0,0,0,.35); transition: transform 120ms ease, box-shadow 120ms ease, opacity 120ms ease; }',
      '.agy-range::-moz-range-thumb { width: 14px; height: 14px; box-sizing: border-box; border-radius: 50%; background: var(--dsw-alias-bg-layer-2, #2c2c2e); border: 2px solid var(--dsw-alias-brand-primary); box-shadow: 0 1px 3px rgba(0,0,0,.35); transition: transform 120ms ease, box-shadow 120ms ease, opacity 120ms ease; }',
      '.agy-range:hover:not(:disabled)::-webkit-slider-thumb, .agy-range:active:not(:disabled)::-webkit-slider-thumb { transform: scale(1.14); }',
      '.agy-range:hover:not(:disabled)::-moz-range-thumb, .agy-range:active:not(:disabled)::-moz-range-thumb { transform: scale(1.14); }',
      '.agy-range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, transparent); }',
      '.agy-range:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, transparent); }',
      '.agy-range.is-custom::-webkit-slider-thumb { opacity: 0.38; border-color: var(--dsw-alias-label-tertiary); }',
      '.agy-range.is-custom::-moz-range-thumb { opacity: 0.38; border-color: var(--dsw-alias-label-tertiary); }',
      '.agy-range.is-custom:hover:not(:disabled)::-webkit-slider-thumb { opacity: 0.9; border-color: var(--dsw-alias-brand-primary); }',
      '.agy-range.is-custom:hover:not(:disabled)::-moz-range-thumb { opacity: 0.9; border-color: var(--dsw-alias-brand-primary); }',
    ].join('\n')

    function ensurePanelStyle() {
      try {
        if (typeof document === 'undefined' || document.head === null || document.head === undefined) return
        const css = `${LIVE_SCROLL_STYLE}\n${PANEL_CSS}`
        let el = document.getElementById(PANEL_STYLE_ID)
        if (el === null) {
          el = document.createElement('style')
          el.id = PANEL_STYLE_ID
          document.head.appendChild(el)
        }
        if (el.textContent !== css) el.textContent = css
      } catch {
        /* ignore */
      }
    }

    const AGY_TITLE_PREFIX = 'agy调用中：“'
    const AGY_TITLE_MAX_CHARS = 24
    const AGY_STATUS_SELECTOR = 'button[data-process-activity]'

    /** 旧式 agy 状态标题超过一行时，收成首段 + …” 并补后引号；已规整或非旧式返回 null。 */
    function normalizeLegacyAgyTitleText(text) {
      if (typeof text !== 'string') return null
      const start = text.indexOf(AGY_TITLE_PREFIX)
      if (start < 0) return null
      const before = text.slice(0, start)
      const detail = text.slice(start)
      const body = detail.slice(AGY_TITLE_PREFIX.length)
      const cleanBody = body.trim()
      if (Array.from(detail).length <= AGY_TITLE_MAX_CHARS && cleanBody.endsWith('”')) return null
      let trimmed = cleanBody
      if (trimmed.endsWith('”')) trimmed = trimmed.slice(0, -1)
      const room = AGY_TITLE_MAX_CHARS - AGY_TITLE_PREFIX.length - 2
      const kept = Array.from(trimmed)
        .slice(0, Math.max(0, room))
        .join('')
        .trimEnd()
        .replace(/(?:…+|\.{2,})$/u, '')
        .trimEnd()
      return `${before}${AGY_TITLE_PREFIX}${kept}…”`
    }

    /**
     * 只改 DSH 聊天状态行的显示文本，不碰工具参数 / 会话记录。
     * 旧会话仍沿用旧式 `agy调用中：“…` 长标题时，把可见标题截到 ≤24 字并以 `…”` 收尾；
     * 新式短标题不含该前缀，直接跳过。React 重渲染写回原字符串时由 MutationObserver 再规整。
     */
    function installAgyStatusTitlePolish() {
      try {
        if (typeof window === 'undefined' || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
        if (window.__agyStatusTitlePolish === true) return
        if (!document.body) {
          document.addEventListener('DOMContentLoaded', installAgyStatusTitlePolish, { once: true })
          return
        }
        window.__agyStatusTitlePolish = true
        let scheduled = false
        let observer = null
        const scan = () => {
          scheduled = false
          try {
            if (!document.body) return
            const buttons = document.querySelectorAll(AGY_STATUS_SELECTOR)
            for (const button of buttons) {
              const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
              let node = walker.nextNode()
              while (node !== null) {
                const next = normalizeLegacyAgyTitleText(node.data)
                if (next !== null && next !== node.data) node.data = next
                node = walker.nextNode()
              }
            }
            if (observer !== null) observer.takeRecords()
          } catch {
            /* ignore */
          }
        }
        const schedule = () => {
          if (scheduled) return
          scheduled = true
          if (typeof queueMicrotask === 'function') queueMicrotask(scan)
          else Promise.resolve().then(scan)
        }
        observer = new MutationObserver(schedule)
        observer.observe(document.body, {
          subtree: true,
          childList: true,
          characterData: true,
        })
        schedule()
      } catch {
        /* ignore */
      }
    }

    /**
     * 全部取 DSH 主题 token，不写死颜色：宿主切浅色/深色时这里自动跟着变。
     * token 名以 dsh-client-ui-theme 的 design-platform.css 为准。
     */
    const tokens = {
      text: 'var(--dsw-alias-label-primary)',
      sub: 'var(--dsw-alias-label-secondary)',
      faint: 'var(--dsw-alias-label-tertiary)',
      line: 'var(--dsw-alias-border-l1)',
      field: 'var(--dsw-alias-bg-layer-1)',
      panel: 'var(--dsw-alias-bg-layer-2, #2c2c2e)',
      // 浮层轮廓：-l1 只有 6% 白，压在深色面板上几乎看不见，用 -l2（12%）
      panelLine: 'var(--dsw-alias-border-l2, rgba(255,255,255,.12))',
      accent: 'var(--dsw-alias-brand-primary)',
      danger: 'var(--dsw-alias-state-error-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      thumb: 'var(--dsw-alias-switch-thumb)',
      hover: 'var(--dsw-alias-interactive-bg-hover)',
      codeBg: 'var(--dsw-alias-markdown-code-block)',
      inlineCodeBg: 'var(--dsw-alias-markdown-inline-code)',
    }

    const styles = {
      wrap: { position: 'relative', display: 'inline-flex', alignItems: 'center' },
      trigger: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 28,
        padding: '0 6px',
        borderRadius: 8,
        border: 'none',
        background: 'transparent',
        color: tokens.sub,
        font: '12px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
        cursor: 'pointer',
      },
      statsWrap: {
        display: 'inline-block',
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        color: tokens.faint,
        fontSize: 10.5,
        transition: 'max-width 180ms ease, opacity 180ms ease, margin-left 180ms ease',
      },
      dot: { width: 6, height: 6, borderRadius: 3, background: 'currentColor', flex: 'none' },
      panel: {
        position: 'fixed',
        zIndex: 2147483000,
        width: 300,
        boxSizing: 'border-box',
        maxHeight: '70vh',
        overflowY: 'auto',
        padding: 14,
        borderRadius: 12,
        border: `1px solid ${tokens.panelLine}`,
        background: tokens.panel,
        boxShadow: 'var(--dsw-elevation-prominent, 0 16px 40px rgba(0,0,0,0.32))',
        color: tokens.text,
        font: '12px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      },
      panelHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
      panelTitle: { fontSize: 13, fontWeight: 600, letterSpacing: 0.2 },
      closeBtn: {
        border: 'none',
        background: 'transparent',
        color: tokens.sub,
        cursor: 'pointer',
        fontSize: 15,
        lineHeight: 1,
        padding: '2px 4px',
        borderRadius: 6,
      },
      row: { display: 'grid', gridTemplateColumns: '64px 1fr', alignItems: 'center', gap: 10 },
      label: { color: tokens.sub },
      control: {
        width: '100%',
        height: 28,
        borderRadius: 8,
        border: `1px solid ${tokens.line}`,
        background: tokens.field,
        color: tokens.text,
        fontSize: 12,
        padding: '0 6px',
      },
      switchTrack: {
        justifySelf: 'end',
        width: 36,
        height: 20,
        borderRadius: 10,
        border: `1px solid ${tokens.line}`,
        background: tokens.field,
        position: 'relative',
        cursor: 'pointer',
        padding: 0,
      },
      switchKnob: {
        position: 'absolute',
        top: 2,
        width: 14,
        height: 14,
        borderRadius: 7,
        background: tokens.sub,
        transition: 'left 120ms ease, background 120ms ease',
      },
      foot: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        marginTop: 2,
        paddingTop: 8,
        borderTop: `1px solid ${tokens.line}`,
      },
      footText: { color: tokens.faint, fontSize: 11 },
      refreshBtn: {
        height: 24,
        padding: '0 10px',
        borderRadius: 7,
        border: `1px solid ${tokens.line}`,
        background: 'transparent',
        color: tokens.text,
        fontSize: 11,
        cursor: 'pointer',
      },
      hint: { color: tokens.faint, fontSize: 11, lineHeight: 1.55 },
      error: { color: tokens.danger, fontSize: 11 },
      toolHead: { display: 'flex', alignItems: 'center', gap: 6, color: tokens.sub, fontSize: 12 },
      stopBtn: {
        height: 20,
        padding: '0 8px',
        borderRadius: 6,
        border: `1px solid ${tokens.line}`,
        background: 'transparent',
        color: tokens.danger,
        fontSize: 10.5,
        lineHeight: 1,
        cursor: 'pointer',
      },
      sectionRow: {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        margin: '1px 0 1px 8px',
        padding: '2px 6px',
        borderRadius: 6,
        color: tokens.faint,
        fontSize: 11.5,
        cursor: 'pointer',
        userSelect: 'none',
      },
      rowChevron: { flex: 'none', width: 10, textAlign: 'center', fontSize: 9, opacity: 0.85 },
      logBody: { margin: '0 0 4px 22px' },
      resultBody: {
        margin: '0 0 6px 22px',
        padding: '8px 10px',
        borderRadius: 8,
        background: 'var(--dsw-alias-bg-layer-1)',
        borderLeft: `2px solid ${tokens.accent}`,
        color: tokens.sub,
        fontSize: 12,
        lineHeight: 1.7,
      },
      liveScroll: {
        maxHeight: 200,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        padding: '2px 0',
        font: '11.5px/1.65 ui-monospace, SFMono-Regular, Consolas, "Cascadia Mono", monospace',
        color: tokens.sub,
      },
      liveRow: {
        display: 'grid',
        gridTemplateColumns: '44px 1fr',
        columnGap: 8,
        alignItems: 'baseline',
        padding: '1px 0',
      },
      liveTag: { textAlign: 'right', fontSize: 10, letterSpacing: 0.2, opacity: 0.9, whiteSpace: 'nowrap' },
      liveText: { minWidth: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word' },
      liveTime: { color: tokens.faint, opacity: 0.6, marginRight: 6, fontSize: 10 },
      mdP: { margin: '3px 0' },
      mdHeading: { margin: '8px 0 4px', fontWeight: 600, color: tokens.text, fontSize: 12.5 },
      mdTable: { borderCollapse: 'collapse', width: '100%', margin: '6px 0' },
      mdTh: {
        border: `1px solid ${tokens.line}`,
        padding: '3px 6px',
        textAlign: 'left',
        color: tokens.text,
        fontSize: 11,
        background: tokens.hover,
      },
      mdTd: { border: `1px solid ${tokens.line}`, padding: '3px 6px', verticalAlign: 'top', fontSize: 11 },
      mdCode: {
        margin: '5px 0',
        padding: '7px 9px',
        borderRadius: 6,
        background: tokens.codeBg,
        overflowX: 'auto',
        fontSize: 11,
        lineHeight: 1.5,
        fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
      },
      mdInlineCode: {
        padding: '0 4px',
        borderRadius: 3,
        background: tokens.inlineCodeBg,
        fontSize: 11,
        fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
      },
      mdList: { margin: '4px 0', paddingLeft: 18 },
      mdLink: { color: tokens.accent, wordBreak: 'break-all' },
      latest: { display: 'inline-flex', alignItems: 'baseline', gap: 6, minWidth: 0, flex: 1, overflow: 'hidden' },
      latestText: {
        color: tokens.faint,
        fontSize: 11,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        minWidth: 0,
      },
      chevron: { color: tokens.faint, fontSize: 10, flex: 'none' },
      statBadge: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        flex: 'none',
        padding: '1px 8px',
        borderRadius: 10,
        border: `1px solid ${tokens.line}`,
        background: tokens.hover,
        color: tokens.faint,
        fontSize: 10.5,
        lineHeight: '16px',
      },
    }

    const DOT_COLOR = {
      green: tokens.success,
      yellow: tokens.warn,
      red: tokens.danger,
      gray: tokens.faint,
    }

    function formatPercent(value) {
      return typeof value === 'number' && Number.isFinite(value) ? `${Math.floor(Math.max(0, value) * 100)}%` : '—'
    }

    function formatResetTime(iso) {
      if (typeof iso !== 'string' || iso === '' || iso.startsWith('1970')) return ''
      const time = Date.parse(iso)
      if (!Number.isFinite(time)) return ''
      const date = new Date(time)
      const mm = String(date.getMonth() + 1).padStart(2, '0')
      const dd = String(date.getDate()).padStart(2, '0')
      const hh = String(date.getHours()).padStart(2, '0')
      const mi = String(date.getMinutes()).padStart(2, '0')
      return `${mm}/${dd} ${hh}:${mi}`
    }

    /** 最近一次成功查询的本机时间（HH:MM）。 */
    function formatClock(ts) {
      const time = Number(ts)
      if (!Number.isFinite(time) || time <= 0) return ''
      const date = new Date(time)
      const hh = String(date.getHours()).padStart(2, '0')
      const mi = String(date.getMinutes()).padStart(2, '0')
      return `${hh}:${mi}`
    }

    /** 5 小时窗口的重置时间只显示时分，避免和小字排不下。 */
    function resetClock(iso) {
      if (typeof iso !== 'string' || iso === '' || iso.startsWith('1970')) return ''
      return formatClock(Date.parse(iso))
    }

    function sessionIdOf(props) {
      const candidates = [
        props && props.sessionId,
        props && props.session && props.session.id,
        props && props.session && props.session.header && props.session.header.id,
      ]
      for (const value of candidates) {
        if (typeof value === 'string' && value !== '') return value
      }
      return ''
    }

    function splitModelId(id) {
      const match = SUFFIX_RE.exec(String(id ?? ''))
      if (match === null) return { base: String(id ?? ''), effort: null }
      return { base: match[1], effort: match[2] }
    }

    function groupModels(models) {
      const groups = []
      const index = new Map()
      for (const entry of models) {
        if (!entry || typeof entry.id !== 'string') continue
        const { base, effort } = splitModelId(entry.id)
        let group = index.get(base)
        if (group === undefined) {
          group = {
            base,
            label: String(entry.label ?? entry.id).replace(/\s*\((?:XHigh|High|Medium|Low)\)\s*$/i, '').trim(),
            efforts: [],
          }
          index.set(base, group)
          groups.push(group)
        }
        if (effort !== null) group.efforts.push({ value: effort, id: entry.id })
      }
      for (const group of groups) {
        group.efforts.sort((a, b) => EFFORT_ORDER.indexOf(a.value) - EFFORT_ORDER.indexOf(b.value))
      }
      return groups
    }

    function SelectCaret(props) {
      return h(
        'svg',
        {
          width: 12,
          height: 12,
          viewBox: '0 0 12 12',
          fill: 'none',
          'aria-hidden': true,
          style: {
            flex: 'none',
            color: tokens.faint,
            transform: props.open === true ? 'rotate(180deg)' : 'none',
            transition: 'transform 140ms ease',
          },
        },
        h('path', {
          d: 'M3 4.5L6 7.5L9 4.5',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    function SelectCheck() {
      return h(
        'svg',
        {
          width: 12,
          height: 12,
          viewBox: '0 0 12 12',
          fill: 'none',
          'aria-hidden': true,
          style: { flex: 'none', color: tokens.accent },
        },
        h('path', {
          d: 'M2.5 6.2L5 8.7L9.5 3.5',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    function CustomSelect(props) {
      const {
        id,
        value,
        options,
        placeholder = '',
        disabled = false,
        ariaLabel,
        open,
        onOpenChange,
        onChange,
        minWidth = 200,
      } = props
      const triggerRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const scrollActiveRef = React.useRef(false)
      const onOpenChangeRef = React.useRef(onOpenChange)
      onOpenChangeRef.current = onOpenChange
      const [pos, setPos] = React.useState(null)
      const [activeIndex, setActiveIndex] = React.useState(0)
      const selectedIndex = options.findIndex((option) => option.value === value)
      const selected = selectedIndex >= 0 ? options[selectedIndex] : null
      const label = selected !== null ? selected.label : placeholder
      const listboxId = `agy-select-list-${id}`
      const optionCount = options.length
      const separatorCount = options.reduce((count, option) => count + (option.dividerAfter === true ? 1 : 0), 0)

      const place = React.useCallback(() => {
        const el = triggerRef.current
        if (el === null || typeof window === 'undefined') return
        const rect = el.getBoundingClientRect()
        const vw = window.innerWidth
        const vh = window.innerHeight
        const width = Math.min(Math.max(rect.width, minWidth), Math.max(160, vw - 16))
        const left = Math.max(8, Math.min(rect.left, vw - width - 8))
        const rows = optionCount * 30 + separatorCount * 9 + 10
        const below = vh - rect.bottom - 8
        const above = rect.top - 8
        const down = below >= Math.min(rows, 320) || below >= above
        const maxHeight = Math.max(96, Math.min(320, down ? below : above))
        if (down) setPos({ left, top: rect.bottom + 4, width, maxHeight })
        else setPos({ left, bottom: vh - rect.top + 4, width, maxHeight })
      }, [minWidth, optionCount, separatorCount])

      React.useLayoutEffect(() => {
        if (!open) {
          setPos(null)
          return
        }
        scrollActiveRef.current = true
        setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0)
        place()
      }, [open, place, selectedIndex])

      const positioned = pos !== null
      React.useEffect(() => {
        if (!open || !positioned) return undefined
        const raf = requestAnimationFrame(() => {
          const menu = menuRef.current
          if (menu !== null && typeof menu.focus === 'function') menu.focus()
        })
        return () => cancelAnimationFrame(raf)
      }, [open, positioned])

      React.useEffect(() => {
        if (!open || !positioned) return
        if (scrollActiveRef.current !== true) return
        scrollActiveRef.current = false
        const menu = menuRef.current
        if (menu === null || typeof menu.querySelector !== 'function') return
        const node = menu.querySelector(`[data-option-index="${activeIndex}"]`)
        if (node !== null && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' })
      }, [open, positioned, activeIndex])

      React.useEffect(() => {
        if (!open) return undefined
        const onResize = () => onOpenChangeRef.current(false)
        const onScroll = (event) => {
          const target = event.target
          if (target === document || target === window) {
            onOpenChangeRef.current(false)
            return
          }
          if (typeof Node === 'undefined' || !(target instanceof Node)) return
          if (menuRef.current !== null && menuRef.current.contains(target)) return
          if (triggerRef.current !== null && target.contains(triggerRef.current)) onOpenChangeRef.current(false)
        }
        window.addEventListener('resize', onResize)
        window.addEventListener('scroll', onScroll, true)
        return () => {
          window.removeEventListener('resize', onResize)
          window.removeEventListener('scroll', onScroll, true)
        }
      }, [open])

      React.useEffect(() => {
        if (open && (disabled || optionCount === 0)) onOpenChangeRef.current(false)
      }, [open, disabled, optionCount])

      const focusTrigger = () => {
        const el = triggerRef.current
        if (el !== null && typeof el.focus === 'function') el.focus()
      }

      const choose = (index) => {
        const option = options[index]
        if (option === undefined) return
        onOpenChange(false)
        if (option.value !== value) onChange(option.value)
        focusTrigger()
      }

      const onMenuKeyDown = (event) => {
        if (optionCount === 0) return
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          scrollActiveRef.current = true
          setActiveIndex((index) => Math.min(optionCount - 1, index + 1))
          return
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault()
          scrollActiveRef.current = true
          setActiveIndex((index) => Math.max(0, index - 1))
          return
        }
        if (event.key === 'Home') {
          event.preventDefault()
          scrollActiveRef.current = true
          setActiveIndex(0)
          return
        }
        if (event.key === 'End') {
          event.preventDefault()
          scrollActiveRef.current = true
          setActiveIndex(Math.max(0, optionCount - 1))
          return
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          choose(activeIndex)
          return
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onOpenChange(false)
          focusTrigger()
          return
        }
        if (event.key === 'Tab') {
          onOpenChange(false)
          focusTrigger()
        }
      }

      const trigger = h(
        'button',
        {
          ref: triggerRef,
          type: 'button',
          disabled,
          className: 'agy-select-btn',
          'data-antigravity-select-trigger': id,
          'aria-haspopup': 'listbox',
          'aria-expanded': open === true,
          'aria-controls': listboxId,
          'aria-label': ariaLabel,
          onClick: () => {
            if (!disabled) onOpenChange(!open)
          },
          onKeyDown: (event) => {
            if (disabled) return
            if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !open) {
              event.preventDefault()
              onOpenChange(true)
            }
          },
          style: {
            width: '100%',
            height: 28,
            boxSizing: 'border-box',
            padding: '0 8px 0 10px',
            borderRadius: 8,
            border: `1px solid ${open ? tokens.accent : tokens.line}`,
            background: tokens.field,
            color: disabled ? tokens.faint : tokens.text,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            minWidth: 0,
            font: 'inherit',
            fontSize: 12,
            cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled ? 0.55 : 1,
            textAlign: 'left',
          },
        },
        h(
          'span',
          { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
          label,
        ),
        h(SelectCaret, { open }),
      )

      let menu = null
      if (open && !disabled && optionCount > 0 && pos !== null) {
        menu = h(
          'div',
          {
            ref: menuRef,
            id: listboxId,
            role: 'listbox',
            tabIndex: -1,
            'aria-label': ariaLabel,
            'aria-activedescendant':
              activeIndex >= 0 && activeIndex < optionCount ? `${listboxId}-opt-${activeIndex}` : undefined,
            'data-antigravity-select-menu': 'true',
            className: LIVE_SCROLL_CLASS,
            onKeyDown: onMenuKeyDown,
            style: {
              position: 'fixed',
              zIndex: 2147483010,
              left: pos.left,
              ...(pos.top !== undefined ? { top: pos.top } : { bottom: pos.bottom }),
              width: pos.width,
              maxHeight: pos.maxHeight,
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              padding: 4,
              boxSizing: 'border-box',
              borderRadius: 10,
              border: `1px solid ${tokens.panelLine}`,
              background: tokens.panel,
              color: tokens.text,
              boxShadow: 'var(--dsw-elevation-prominent, 0 12px 32px rgba(0,0,0,0.36))',
              outline: 'none',
              font: '12px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
            },
          },
          options.flatMap((option, index) => {
            const active = option.value === value
            const highlighted = index === activeIndex
            const row = h(
              'div',
              {
                key: `option-${option.value}-${index}`,
                id: `${listboxId}-opt-${index}`,
                role: 'option',
                'aria-selected': active,
                'data-option-index': index,
                tabIndex: -1,
                onMouseDown: (event) => event.preventDefault(),
                onMouseEnter: () => {
                  scrollActiveRef.current = false
                  setActiveIndex(index)
                },
                onClick: () => choose(index),
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  minHeight: 28,
                  padding: '4px 8px',
                  boxSizing: 'border-box',
                  borderRadius: 6,
                  fontSize: 12,
                  lineHeight: '18px',
                  cursor: 'pointer',
                  userSelect: 'none',
                  color: active ? tokens.accent : tokens.text,
                  fontWeight: active ? 500 : 400,
                  background: highlighted
                    ? active
                      ? 'color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent)'
                      : tokens.hover
                    : active
                      ? 'color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent)'
                      : 'transparent',
                },
              },
              h(
                'span',
                { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                option.label,
              ),
              active ? h(SelectCheck) : null,
            )
            if (option.dividerAfter !== true) return [row]
            return [
              row,
              h('div', {
                key: `divider-${index}`,
                role: 'separator',
                style: { height: 1, margin: '4px 4px', background: tokens.line },
              }),
            ]
          }),
        )
      }

      const menuNode =
        menu === null
          ? null
          : ReactDOM !== null && typeof ReactDOM.createPortal === 'function' && typeof document !== 'undefined' && document.body
            ? ReactDOM.createPortal(menu, document.body)
            : menu

      return h(React.Fragment, null, trigger, menuNode)
    }

    function PermissionSegmented(props) {
      const value = props.value
      const onChange = props.onChange
      const rejectRef = React.useRef(null)
      const allowRef = React.useRef(null)
      const refs = { reject: rejectRef, allow: allowRef }
      const choose = (next) => {
        if (next === value) return
        onChange(next)
        const el = refs[next] ? refs[next].current : null
        if (el !== null && typeof el.focus === 'function') el.focus()
      }
      const options = [
        { value: 'reject', label: '拒绝', hint: '拒绝子代理的工具请求（reject）' },
        { value: 'allow', label: '允许', hint: '允许子代理的工具请求（allow）：可在无确认的情况下执行命令与写文件' },
      ]
      return h(
        'div',
        {
          role: 'radiogroup',
          'aria-label': '工具权限',
          style: {
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 2,
            height: 28,
            padding: 2,
            boxSizing: 'border-box',
            borderRadius: 8,
            border: `1px solid ${tokens.line}`,
            background: tokens.field,
          },
        },
        options.map((option) => {
          const selected = value === option.value
          const warn = option.value === 'allow'
          return h(
            'button',
            {
              key: option.value,
              ref: refs[option.value],
              type: 'button',
              role: 'radio',
              'aria-checked': selected,
              tabIndex: selected ? 0 : -1,
              title: option.hint,
              className: 'agy-seg-btn',
              onClick: () => choose(option.value),
              onKeyDown: (event) => {
                if (
                  event.key === 'ArrowLeft' ||
                  event.key === 'ArrowRight' ||
                  event.key === 'ArrowUp' ||
                  event.key === 'ArrowDown'
                ) {
                  event.preventDefault()
                  choose(option.value === 'allow' ? 'reject' : 'allow')
                }
              },
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                height: 22,
                padding: 0,
                borderRadius: 6,
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: selected
                  ? warn
                    ? 'color-mix(in srgb, var(--dsw-alias-state-warn-primary) 42%, transparent)'
                    : tokens.panelLine
                  : 'transparent',
                background: selected
                  ? warn
                    ? 'color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, var(--dsw-alias-bg-layer-2, #2c2c2e))'
                    : tokens.panel
                  : 'transparent',
                color: selected ? (warn ? tokens.warn : tokens.text) : tokens.sub,
                font: 'inherit',
                fontSize: 12,
                fontWeight: selected ? 600 : 400,
                cursor: 'pointer',
                boxShadow: selected && !warn ? '0 1px 2px rgba(0,0,0,0.18)' : 'none',
              },
            },
            warn
              ? h('span', {
                  style: {
                    width: 5,
                    height: 5,
                    borderRadius: 3,
                    background: selected ? tokens.warn : tokens.faint,
                    flex: 'none',
                  },
                })
              : null,
            option.label,
          )
        }),
      )
    }

    /** Codex / Claude 的额度卡片：DeepSeek 余额、官方套餐窗口或不可用说明。 */
    function GenericQuotaCard(props) {
      const quota = props.quota
      const dotColor = DOT_COLOR[quota.level] ?? tokens.faint
      const cardStyle = {
        borderRadius: 8,
        border: `1px solid ${tokens.line}`,
        background: tokens.field,
        overflow: 'hidden',
        minWidth: 0,
      }
      const money = (value) => {
        const number = Number(value)
        if (!Number.isFinite(number)) return typeof value === 'string' && value !== '' ? value : '—'
        try {
          return number.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        } catch {
          return number.toFixed(2)
        }
      }
      const symbol = quota.currency === 'CNY' ? '¥' : quota.currency === 'USD' ? '$' : quota.currency ? `${quota.currency} ` : ''
      let content = null
      if (quota.mode === 'balance') {
        const available = quota.available !== false
        content = h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 4, padding: '8px 10px', minWidth: 0 } },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0 } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
              h('span', { style: { width: 6, height: 6, borderRadius: 3, background: dotColor, flex: 'none' } }),
              h('span', { style: { fontSize: 11.5, fontWeight: 500, color: tokens.sub } }, `${quota.provider || 'DeepSeek'} 余额`),
            ),
            h(
              'span',
              {
                style: {
                  fontSize: 16,
                  fontWeight: 600,
                  lineHeight: 1.2,
                  fontVariantNumeric: 'tabular-nums',
                  color: available ? tokens.text : tokens.danger,
                  whiteSpace: 'nowrap',
                },
              },
              `${symbol}${money(quota.totalText !== '' && quota.totalText !== undefined ? quota.totalText : quota.total)}`,
            ),
          ),
          h(
            'span',
            { style: { fontSize: 10, color: tokens.faint, lineHeight: 1.35 } },
            `${available ? '充值' : '余额不足'} ${symbol}${money(quota.toppedUp)} · 赠送 ${symbol}${money(quota.granted)}`,
          ),
        )
      } else if (quota.mode === 'buckets' && Array.isArray(quota.groups) && quota.groups.length > 0) {
        content = h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
          quota.groups.map((group, index) => {
            const groupColor = DOT_COLOR[group.level] ?? dotColor
            const buckets = Array.isArray(group.buckets) ? group.buckets : []
            return h(
              'div',
              {
                key: group.id || `group-${index}`,
                style: {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: '7px 10px',
                  borderTop: index === 0 ? 'none' : `1px solid ${tokens.line}`,
                  minWidth: 0,
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                h('span', { style: { width: 6, height: 6, borderRadius: 3, background: groupColor, flex: 'none' } }),
                h('span', { style: { fontSize: 11.5, fontWeight: 500, color: tokens.sub } }, group.label || quota.provider || '额度'),
              ),
              ...buckets.map((bucket, bucketIndex) => {
                const pct =
                  typeof bucket.remaining === 'number' && Number.isFinite(bucket.remaining)
                    ? Math.max(0, Math.min(100, Math.floor(bucket.remaining * 100)))
                    : 0
                const reset = bucket.resetAt
                  ? bucket.windowMinutes && bucket.windowMinutes <= 360
                    ? resetClock(bucket.resetAt)
                    : formatResetTime(bucket.resetAt)
                  : ''
                const used = typeof bucket.usedPercent === 'number' ? Math.round(bucket.usedPercent * 10) / 10 : null
                return h(
                  'div',
                  { key: bucket.id || bucketIndex, style: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 } },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6, minWidth: 0 } },
                    h('span', { style: { fontSize: 10.5, color: tokens.faint } }, bucket.label || '额度'),
                    h(
                      'span',
                      { style: { fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: groupColor } },
                      formatPercent(bucket.remaining),
                    ),
                  ),
                  h(
                    'div',
                    { style: { height: 3, borderRadius: 2, background: tokens.line, overflow: 'hidden' } },
                    h('div', { style: { height: '100%', width: `${pct}%`, borderRadius: 2, background: groupColor } }),
                  ),
                  h(
                    'span',
                    { style: { fontSize: 9.5, color: tokens.faint } },
                    `${used === null ? '' : `已用 ${used}%`}${used !== null && reset ? ' · ' : ''}${reset ? `重置 ${reset}` : ''}`,
                  ),
                )
              }),
            )
          }),
        )
      } else {
        content = h(
          'div',
          { style: { padding: '8px 10px', color: tokens.faint, fontSize: 11, lineHeight: 1.45, overflowWrap: 'anywhere' } },
          quota.note || quota.error || '暂无额度数据',
        )
      }
      const footerParts = []
      if (quota.error && (quota.mode === 'balance' || quota.mode === 'buckets')) footerParts.push('上次刷新失败，显示的是旧值')
      if (quota.mode !== 'unavailable' && quota.note) footerParts.push(String(quota.note))
      if (quota.checkedAt) {
        const clock = formatClock(quota.checkedAt)
        if (clock !== '') footerParts.push(`最近刷新 ${clock}`)
      }
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } },
        h('div', { style: cardStyle }, content),
        footerParts.length > 0
          ? h(
              'span',
              {
                style: {
                  ...styles.hint,
                  color: quota.error ? tokens.warn : tokens.faint,
                  overflowWrap: 'anywhere',
                },
              },
              footerParts.join(' · '),
            )
          : null,
      )
    }

    function Control(props) {
      const sid = sessionIdOf(props)
      const [open, setOpen] = React.useState(false)
      const [state, setState] = React.useState(null)
      const [error, setError] = React.useState('')
      const [refreshing, setRefreshing] = React.useState(false)
      const [runs, setRuns] = React.useState([])
      const [anchor, setAnchor] = React.useState(null)
      const [hovered, setHovered] = React.useState(false)
      const [flash, setFlash] = React.useState(false)
      const [quotaState, setQuota] = React.useState(null)
      const [cliModels, setCliModels] = React.useState({})
      const [cliModelsLoading, setCliModelsLoading] = React.useState(false)
      const [manualModel, setManualModel] = React.useState(false)
      const [quotaLoading, setQuotaLoading] = React.useState(false)
      const [promptDraft, setPromptDraft] = React.useState('')
      const [promptDirty, setPromptDirty] = React.useState(false)
      const [pendingCustom, setPendingCustom] = React.useState(false)
      const [savingPrompt, setSavingPrompt] = React.useState(false)
      const [openSelectId, setOpenSelectId] = React.useState(null)
      const [dragIndex, setDragIndex] = React.useState(null)
      const [promptExpanded, setPromptExpanded] = React.useState(false)
      const [cliModelDraft, setCliModelDraft] = React.useState('')
      const triggerRef = React.useRef(null)
      const flashTimerRef = React.useRef(null)
      const quotaTimerRef = React.useRef(null)
      const quotaSeqRef = React.useRef(0)
      const modelsSeqRef = React.useRef(0)
      const promptDirtyRef = React.useRef(false)
      const openSelectIdRef = React.useRef(null)
      const dragIndexRef = React.useRef(null)
      const rangePointerRef = React.useRef(false)
      const rangeRef = React.useRef(null)
      const rangeCleanupRef = React.useRef(null)
      const commitSliderIndexRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const lastPresetRef = React.useRef('balanced')

      const effective = state ? state.session || state.global : null
      const usage = state && state.usage && typeof state.usage === 'object' ? state.usage : null
      promptDirtyRef.current = promptDirty || pendingCustom
      openSelectIdRef.current = openSelectId

      const cancelRangeDrag = () => {
        const cleanup = rangeCleanupRef.current
        rangeCleanupRef.current = null
        if (typeof cleanup === 'function') {
          try {
            cleanup()
          } catch {
            /* ignore */
          }
        }
        rangePointerRef.current = false
        dragIndexRef.current = null
        setDragIndex(null)
      }

      React.useEffect(() => {
        ensurePanelStyle()
      }, [])

      React.useEffect(
        () => () => {
          const cleanup = rangeCleanupRef.current
          rangeCleanupRef.current = null
          if (typeof cleanup === 'function') {
            try {
              cleanup()
            } catch {
              /* ignore */
            }
          }
          rangePointerRef.current = false
          dragIndexRef.current = null
        },
        [],
      )

      React.useEffect(() => {
        if (open) return
        setOpenSelectId(null)
        cancelRangeDrag()
      }, [open])

      const load = React.useCallback(async () => {
        try {
          const response = await fetch(`${STATE_URL}?sid=${encodeURIComponent(sid)}`, {
            headers: { accept: 'application/json' },
          })
          const value = await response.json()
          if (value && value.ok === true) {
            setState(value)
            setError('')
            // 未保存的草稿不被后台刷新（如工具运行结束）覆盖。
            if (promptDirtyRef.current !== true) {
              const fresh = value.session || value.global
              setPromptDraft(fresh && typeof fresh.customPrompt === 'string' ? fresh.customPrompt : '')
            }
          } else {
            setError('读取设置失败')
          }
        } catch {
          setError('读取设置失败')
        }
      }, [sid])

      /**
       * 拉额度。只由三个时机触发：手动刷新（force）、运行结束后读缓存、初次挂载读缓存。
       * cacheOnly=true 只读宿主内存缓存，没有就显示「未检查」，绝不主动起 agy。
       * 失败时服务端会带上一次结果，前端保留旧值，不把面板闪成「未知」。
       */
      const loadQuota = React.useCallback(
        async ({ force = false, maxAgeMs = 10 * 60 * 1000, cacheOnly = false } = {}) => {
          const seq = ++quotaSeqRef.current
          setQuotaLoading(true)
          try {
            const params = new URLSearchParams({ sid })
            if (cacheOnly) params.set('cacheOnly', '1')
            else if (force) params.set('force', '1')
            else params.set('maxAge', String(maxAgeMs))
            const response = await fetch(`${QUOTA_URL}?${params.toString()}`, {
              headers: { accept: 'application/json' },
            })
            const value = await response.json()
            if (seq === quotaSeqRef.current && value && value.ok === true) setQuota(value)
          } catch {
            /* 额度读失败只影响显示，不影响设置 */
          } finally {
            if (seq === quotaSeqRef.current) setQuotaLoading(false)
          }
        },
        [sid],
      )

      const loadUniqueModels = React.useCallback(async (engineId, { force = false } = {}) => {
        if (engineId !== 'codex' && engineId !== 'claude') return
        const seq = ++modelsSeqRef.current
        setCliModelsLoading(true)
        try {
          const params = new URLSearchParams({ engine: engineId })
          if (force) params.set('force', '1')
          const response = await fetch(`${MODELS_URL}?${params.toString()}`, { headers: { accept: 'application/json' } })
          const value = await response.json()
          if (seq === modelsSeqRef.current && value && value.ok === true && value.engine === engineId) {
            setCliModels((previous) => ({ ...previous, [engineId]: value }))
          } else if (seq === modelsSeqRef.current) {
            setCliModels((previous) => ({
              ...previous,
              [engineId]: {
                ok: false,
                engine: engineId,
                models: Array.isArray(previous[engineId]?.models) ? previous[engineId].models : [],
                error: value && value.error ? String(value.error) : '读取模型列表失败',
              },
            }))
          }
        } catch {
          if (seq === modelsSeqRef.current) {
            setCliModels((previous) => ({
              ...previous,
              [engineId]: {
                ok: false,
                engine: engineId,
                models: Array.isArray(previous[engineId]?.models) ? previous[engineId].models : [],
                error: '读取模型列表失败',
              },
            }))
          }
        } finally {
          if (seq === modelsSeqRef.current) setCliModelsLoading(false)
        }
      }, [])

      React.useEffect(() => {
        load()
        // 初次挂载只读宿主缓存，不主动查 agy；没有缓存就保持「未检查」，由手动刷新或运行前后触发。
        void loadQuota({ cacheOnly: true })
        const onFinished = () => {
          void load()
          // 运行结束后服务端会异步强制刷新额度；这里读两次缓存更新状态点，全程不阻塞也不主动查询。
          void loadQuota({ cacheOnly: true })
          if (quotaTimerRef.current !== null) clearTimeout(quotaTimerRef.current)
          quotaTimerRef.current = setTimeout(() => {
            void loadQuota({ cacheOnly: true })
          }, 8000)
          setFlash(true)
          if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
          flashTimerRef.current = setTimeout(() => setFlash(false), 5000)
        }
        runBus.addEventListener(RUN_FINISHED, onFinished)
        return () => {
          runBus.removeEventListener(RUN_FINISHED, onFinished)
          if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
          if (quotaTimerRef.current !== null) clearTimeout(quotaTimerRef.current)
        }
      }, [load, loadQuota])

      const loadRuns = React.useCallback(async () => {
        try {
          const query = sid === '' ? '' : `?sid=${encodeURIComponent(sid)}`
          const response = await fetch(`${RUNS_URL}${query}`, { headers: { accept: 'application/json' } })
          const value = await response.json()
          if (value && value.ok === true && Array.isArray(value.runs)) setRuns(value.runs)
        } catch {
          /* 运行列表失败不影响设置 */
        }
      }, [sid])

      React.useEffect(() => {
        if (!open) {
          setRuns([])
          return undefined
        }
        loadRuns()
        const timer = setInterval(loadRuns, 2000)
        return () => clearInterval(timer)
      }, [open, loadRuns])

      React.useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          const rawTarget = event.target
          const target = rawTarget && rawTarget.nodeType === 3 ? rawTarget.parentElement : rawTarget
          const closest = target && typeof target.closest === 'function' ? target.closest.bind(target) : null
          if (closest !== null && closest('[data-antigravity-select-menu]') !== null) return
          const inPanel = closest !== null ? closest('[data-antigravity-panel]') : null
          if (inPanel !== null) {
            if (openSelectIdRef.current !== null) {
              const pickerTrigger = closest('[data-antigravity-select-trigger]')
              const triggerId =
                pickerTrigger !== null ? pickerTrigger.getAttribute('data-antigravity-select-trigger') : null
              if (triggerId !== openSelectIdRef.current) setOpenSelectId(null)
            }
            return
          }
          if (triggerRef.current && triggerRef.current.contains(target)) {
            setOpenSelectId(null)
            return
          }
          setOpenSelectId(null)
          setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          if (openSelectIdRef.current !== null) {
            event.preventDefault()
            event.stopPropagation()
            const openedId = openSelectIdRef.current
            setOpenSelectId(null)
            requestAnimationFrame(() => {
              const panel = panelRef.current
              const el = panel !== null ? panel.querySelector(`[data-antigravity-select-trigger="${openedId}"]`) : null
              if (el !== null && typeof el.focus === 'function') el.focus()
            })
            return
          }
          setOpen(false)
        }
        document.addEventListener('mousedown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('mousedown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [open])

      const save = React.useCallback(
        async (patch) => {
          try {
            const response = await fetch(STATE_URL, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sid, ...patch }),
            })
            const value = await response.json()
            if (value && value.ok === true) {
              setState(value)
              setError('')
              return true
            }
            setError(value && value.error ? String(value.error) : '保存失败')
            return false
          } catch {
            setError('保存失败')
            return false
          }
        },
        [sid],
      )

      const killRun = React.useCallback(
        async (id) => {
          try {
            await fetch(RUNS_URL, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action: 'kill', id, sid }),
            })
          } catch {
            /* ignore */
          }
          loadRuns()
        },
        [loadRuns, sid],
      )

      const measureAnchor = React.useCallback(() => {
        const el = triggerRef.current
        if (!el) return null
        const rect = el.getBoundingClientRect()
        const vw = window.innerWidth || document.documentElement.clientWidth || 0
        const vh = window.innerHeight || document.documentElement.clientHeight || 0
        if (vw <= 0 || vh <= 0) return null
        const margin = 8
        const gap = 6
        const width = Math.max(1, Math.min(300, vw - margin * 2))
        const left = Math.max(margin, Math.min(rect.left, Math.max(margin, vw - width - margin)))
        const spaceAbove = Math.max(0, rect.top - gap - margin)
        const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin)
        const openAbove = spaceAbove >= spaceBelow
        const room = openAbove ? spaceAbove : spaceBelow
        // 高度必须同时受空间和 70vh 限制；padding 计入 border-box，不能把顶边顶出视口。
        const maxHeight = Math.max(1, Math.min(Math.floor(vh * 0.7), room))
        return openAbove
          ? { left, width, maxHeight, bottom: Math.max(margin, vh - rect.top + gap) }
          : { left, width, maxHeight, top: Math.max(margin, rect.bottom + gap) }
      }, [])

      const toggle = () => {
        const next = measureAnchor()
        if (next) setAnchor(next)
        setOpen((value) => !value)
        if (!open) {
          load()
          // 点开设置：按 10 分钟缓存取额度。10 分钟内（含运行前后刚查过的）直接用缓存，过期才查 agy。
          void loadQuota({ maxAgeMs: 10 * 60 * 1000 })
        }
      }

      React.useEffect(() => {
        if (!open) return undefined
        const onResize = () => {
          const next = measureAnchor()
          if (next) setAnchor(next)
        }
        window.addEventListener('resize', onResize)
        window.visualViewport?.addEventListener('resize', onResize)
        return () => {
          window.removeEventListener('resize', onResize)
          window.visualViewport?.removeEventListener('resize', onResize)
        }
      }, [open, measureAnchor])

      const enabled = effective ? effective.enabled === true : false
      const engines = state && Array.isArray(state.engines) && state.engines.length > 0 ? state.engines : FALLBACK_ENGINES
      const engineAvailability = state && state.engineAvailability && typeof state.engineAvailability === 'object' ? state.engineAvailability : {}
      const engine = effective && typeof effective.engine === 'string' ? effective.engine : 'antigravity'
      const engineAvailable = engineAvailability[engine] !== false
      const quota = quotaState && (quotaState.engine || 'antigravity') === engine ? quotaState : null
      // 状态点：插件关闭 → 灰；额度未知/查询失败 → 灰；其余按周/5h 剩余比例分级。
      const dotState =
        enabled !== true
          ? 'gray'
          : engine !== 'antigravity'
            ? !engineAvailable
              ? 'red'
              : quota && (quota.mode === 'balance' || quota.mode === 'buckets') && typeof quota.level === 'string'
                ? quota.level
                : 'green'
            : quota && typeof quota.level === 'string' && quota.level !== 'unknown'
              ? quota.level
              : 'gray'
      const currentQuotaGroup = quota && quota.group && quota.quota ? quota.quota[quota.group] : null
      const fiveHourUsedPct = usedPercentOf(currentQuotaGroup?.fiveHour)
      const permission = effective && effective.permission === 'allow' ? 'allow' : 'reject'
      const model = effective ? effective.model || 'follow' : 'follow'
      const engineMeta = engines.find((item) => item.id === engine) || engines[0] || FALLBACK_ENGINES[0]
      const engineTitle = engineMeta.title || ENGINE_TITLES[engine] || 'Antigravity'
      const engineShort = engineMeta.short || 'agy'
      const engineEffort = engine === 'codex' ? effective?.codexEffort || 'follow' : engine === 'claude' ? effective?.claudeEffort || 'follow' : 'follow'
      const engineModel =
        engine === 'codex' ? effective?.codexModel || 'follow' : engine === 'claude' ? effective?.claudeModel || 'follow' : 'follow'
      const engineModelField = engine === 'codex' ? 'codexModel' : 'claudeModel'
      const engineEffortField = engine === 'codex' ? 'codexEffort' : 'claudeEffort'
      const engineEffortOptions = Array.isArray(engineMeta.effortOptions) ? engineMeta.effortOptions : []
      const models = state && state.global && Array.isArray(state.global.models) ? state.global.models : []
      const groups = groupModels(models)
      const cliModelResponse = engine !== 'antigravity' && cliModels ? cliModels[engine] || null : null
      const cliModelList = cliModelResponse && Array.isArray(cliModelResponse.models) ? cliModelResponse.models : []
      const hasCliModelList = cliModelList.length > 0
      const selectedCliModel = cliModelList.find((item) => item && item.id === engineModel) || null
      // follow 的默认模型未必是 priority 列表的第一项；不要用首项裁剪 effort。
      const activeCliModel = engineModel === 'follow' ? null : selectedCliModel
      const activeCliEfforts =
        activeCliModel && Array.isArray(activeCliModel.efforts)
          ? activeCliModel.efforts.filter((value) => typeof value === 'string' && value !== '')
          : []
      const effortSelectBase =
        activeCliEfforts.length > 0
          ? [
              { value: 'follow', label: '跟随引擎默认' },
              ...activeCliEfforts.map((value) => ({ value, label: EFFORT_LABEL[value] ?? value })),
            ]
          : engineEffortOptions.length > 0
            ? engineEffortOptions
            : [{ value: 'follow', label: '跟随引擎默认' }]
      const engineEffortSelectOptions =
        engineEffort !== 'follow' && !effortSelectBase.some((item) => item.value === engineEffort)
          ? [...effortSelectBase, { value: engineEffort, label: EFFORT_LABEL[engineEffort] ?? engineEffort }]
          : effortSelectBase
      const promptPresets =
        state && state.promptPresetsByEngine && Array.isArray(state.promptPresetsByEngine[engine])
          ? state.promptPresetsByEngine[engine]
          : state && Array.isArray(state.promptPresets)
            ? state.promptPresets
            : []
      const maxPromptLength =
        state && Number.isFinite(state.maxCustomPromptLength) && state.maxCustomPromptLength > 0
          ? state.maxCustomPromptLength
          : 2000
      const savedCustomPrompt = effective && typeof effective.customPrompt === 'string' ? effective.customPrompt : ''
      const savedCustomClean = savedCustomPrompt.replace(/\r\n?/g, '\n').replace(/\0/g, '').trim()
      const serverPromptPreset = effective && typeof effective.promptPreset === 'string' ? effective.promptPreset : 'balanced'
      const shownPromptPreset = pendingCustom ? 'custom' : serverPromptPreset
      const activePromptPreset = promptPresets.find((preset) => preset.id === shownPromptPreset) || null
      const sliderServerIndex = SLIDER_PRESET_IDS.indexOf(serverPromptPreset)
      if (sliderServerIndex >= 0) lastPresetRef.current = serverPromptPreset
      const rememberedPresetIndex = SLIDER_PRESET_IDS.indexOf(lastPresetRef.current)
      const baseSliderIndex = sliderServerIndex >= 0 ? sliderServerIndex : rememberedPresetIndex >= 0 ? rememberedPresetIndex : 2
      const displaySliderIndex = dragIndex !== null ? dragIndex : baseSliderIndex
      const shownIsCustom = shownPromptPreset === 'custom'
      const activeSliderPreset =
        dragIndex !== null
          ? promptPresets.find((preset) => preset.id === SLIDER_PRESET_IDS[dragIndex]) || null
          : activePromptPreset
      const sliderDescription =
        activeSliderPreset && typeof activeSliderPreset.description === 'string' ? activeSliderPreset.description : ''
      const sliderValueText =
        shownIsCustom && dragIndex === null
          ? '自定义'
          : SLIDER_SHORT_LABEL[SLIDER_PRESET_IDS[displaySliderIndex]] || ''
      const promptReady = promptPresets.length > 0 && effective !== null
      const sliderDimmed = shownIsCustom && dragIndex === null
      const collapsiblePromptText =
        activePromptPreset && typeof activePromptPreset.text === 'string' ? activePromptPreset.text : ''

      React.useEffect(() => {
        setCliModelDraft(engineModel === 'follow' ? '' : engineModel)
      }, [engine, engineModel])

      React.useEffect(() => {
        setManualModel(false)
      }, [engine])

      React.useEffect(() => {
        if (open && (engine === 'codex' || engine === 'claude')) void loadUniqueModels(engine)
      }, [open, engine, loadUniqueModels])

      React.useEffect(() => {
        // 只有自定义档默认展开；切到其余档位（含滑条/标签切换）或关闭重开都回到对应默认。
        setPromptExpanded(shownPromptPreset === 'custom')
      }, [open, shownPromptPreset])
      const promptDraftClean = promptDraft.replace(/\r\n?/g, '\n').replace(/\0/g, '').trim()
      const promptTooLong = promptDraftClean.length > maxPromptLength
      const promptEmpty = promptDraftClean.length === 0
      // 草稿归一化后和已保存文本一致时不算未保存（改了又改回原值）。
      const promptHasUnsaved = pendingCustom || promptDraftClean !== savedCustomClean
      const canSavePrompt = promptHasUnsaved && !promptEmpty && !promptTooLong && !savingPrompt

      const current = model === 'follow' ? null : splitModelId(model)
      const currentBase = current === null ? '' : current.base
      const currentEffort = current === null ? null : current.effort
      const currentGroup = groups.find((group) => group.base === currentBase)

      const chooseBase = (base) => {
        if (base === 'follow') {
          save({ model: 'follow' })
          return
        }
        const group = groups.find((item) => item.base === base)
        if (group === undefined) return
        if (group.efforts.length === 0) {
          save({ model: group.base })
          return
        }
        const keep = currentEffort !== null && group.efforts.some((item) => item.value === currentEffort)
        const next =
          (keep ? currentEffort : null) ??
          (group.efforts.find((item) => item.value === 'high') ?? group.efforts[group.efforts.length - 1]).value
        save({ model: `${group.base}-${next}` })
      }

      const commitCliModel = () => {
        if (engine !== 'codex' && engine !== 'claude') return
        const raw = cliModelDraft.trim()
        const value = raw === '' ? 'follow' : raw
        if (value !== 'follow' && !/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[0-9]+[kKmM]\])?$/.test(value)) {
          setError('模型 ID 只能包含字母、数字、点、下划线和连字符，可选 [1M] 后缀')
          return
        }
        if (value === engineModel) {
          setManualModel(false)
          return
        }
        void save({ [engineModelField]: value }).then((ok) => {
          if (ok) setManualModel(false)
        })
      }

      const selectPromptPreset = (id) => {
        if (id === shownPromptPreset) return
        setError('')
        if (id !== 'custom' && pendingCustom && id === serverPromptPreset) {
          // 首次选自定义还没保存就切回原档：本地取消草稿即可，不必发一次幂等 POST。
          promptDirtyRef.current = false
          setPendingCustom(false)
          setPromptDirty(false)
          setPromptDraft(savedCustomPrompt)
          return
        }
        if (id === 'custom') {
          if (savedCustomPrompt !== '') {
            // 已有保存过的自定义文案：直接切到自定义档，编辑框回显已保存文本。
            promptDirtyRef.current = false
            setPendingCustom(false)
            setPromptDirty(false)
            setPromptDraft(savedCustomPrompt)
            void save({ promptPreset: 'custom' })
            return
          }
          // 第一次用自定义：不立刻落盘，先把当前档位文案填进草稿，等用户点保存再生效。
          const source =
            promptPresets.find((preset) => preset.id === serverPromptPreset) ||
            promptPresets.find((preset) => preset.id === 'balanced')
          promptDirtyRef.current = true
          setPendingCustom(true)
          setPromptDirty(false)
          setPromptDraft(source && typeof source.text === 'string' ? source.text : '')
          return
        }
        promptDirtyRef.current = false
        setPendingCustom(false)
        setPromptDirty(false)
        setPromptDraft(savedCustomPrompt)
        void save({ promptPreset: id })
      }

      const fillDefaultPrompt = () => {
        const balanced = promptPresets.find((preset) => preset.id === 'balanced')
        if (!balanced) return
        promptDirtyRef.current = true
        setPromptDraft(typeof balanced.text === 'string' ? balanced.text : '')
        setPromptDirty(true)
        setError('')
      }

      const saveCustomPrompt = async () => {
        if (savingPrompt) return
        if (!promptHasUnsaved) return
        const text = promptDraft.replace(/\r\n?/g, '\n').replace(/\0/g, '').trim()
        if (text === '') {
          setError('自定义提示词不能为空')
          return
        }
        if (text.length > maxPromptLength) {
          setError(`自定义提示词不能超过 ${maxPromptLength} 字`)
          return
        }
        setSavingPrompt(true)
        try {
          const ok = await save({ promptPreset: 'custom', customPrompt: text })
          if (ok) {
            promptDirtyRef.current = false
            setPromptDraft(text)
            setPromptDirty(false)
            setPendingCustom(false)
          }
        } finally {
          setSavingPrompt(false)
        }
      }

      const toggleCustomPrompt = () => {
        if (shownPromptPreset !== 'custom') {
          selectPromptPreset('custom')
          return
        }
        const fallback = SLIDER_PRESET_IDS.indexOf(lastPresetRef.current) >= 0 ? lastPresetRef.current : 'balanced'
        if (pendingCustom && fallback === serverPromptPreset) {
          promptDirtyRef.current = false
          setPendingCustom(false)
          setPromptDirty(false)
          setPromptDraft(savedCustomPrompt)
          setError('')
          return
        }
        selectPromptPreset(fallback)
      }

      const commitSliderIndex = (raw) => {
        const index = Math.max(0, Math.min(SLIDER_PRESET_IDS.length - 1, Number(raw)))
        if (!Number.isFinite(index)) return
        const id = SLIDER_PRESET_IDS[index]
        if (id !== undefined && shownPromptPreset !== id) selectPromptPreset(id)
      }
      commitSliderIndexRef.current = commitSliderIndex

      const onSliderChange = (event) => {
        const raw = Number(event.target.value)
        if (!Number.isFinite(raw)) return
        const index = Math.max(0, Math.min(SLIDER_PRESET_IDS.length - 1, Math.round(raw)))
        if (rangePointerRef.current) {
          dragIndexRef.current = index
          setDragIndex(index)
          return
        }
        commitSliderIndex(index)
      }

      const onSliderPointerDown = () => {
        if (!promptReady) return
        if (typeof rangeCleanupRef.current === 'function') {
          try {
            rangeCleanupRef.current()
          } catch {
            /* ignore */
          }
          rangeCleanupRef.current = null
        }
        rangePointerRef.current = true
        dragIndexRef.current = null
        const onUp = () => finish(true)
        const onCancel = () => finish(false)
        const remove = () => {
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onCancel)
          if (rangeCleanupRef.current === remove) rangeCleanupRef.current = null
        }
        const finish = (commit) => {
          if (!rangePointerRef.current) return
          remove()
          rangePointerRef.current = false
          let index = dragIndexRef.current
          dragIndexRef.current = null
          setDragIndex(null)
          if (!commit) return
          if (index === null || index === undefined) {
            const raw = rangeRef.current !== null ? Number(rangeRef.current.value) : NaN
            index = Number.isFinite(raw) ? raw : null
          }
          if (index !== null) commitSliderIndexRef.current?.(index)
        }
        rangeCleanupRef.current = remove
        window.addEventListener('pointerup', onUp, { once: true })
        window.addEventListener('pointercancel', onCancel, { once: true })
      }

      // 关掉面板时丢弃未保存的草稿；重新打开后回到服务端已保存的档位。
      React.useEffect(() => {
        if (open) return
        promptDirtyRef.current = false
        setPendingCustom(false)
        setPromptDirty(false)
        setPromptDraft(savedCustomPrompt)
      }, [open])

      // 组件被复用到另一个会话时，丢弃上一个会话的草稿与未保存状态。
      React.useEffect(() => {
        promptDirtyRef.current = false
        setPendingCustom(false)
        setPromptDirty(false)
        setSavingPrompt(false)
        setPromptDraft('')
        setOpenSelectId(null)
        cancelRangeDrag()
      }, [sid])

      const icon = h('img', {
        src: 'data:image/png;base64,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',
        width: 14,
        height: 14,
        alt: '',
        'aria-hidden': true,
        style: { borderRadius: 3, flex: 'none', display: 'block' },
      })

      const engineIcon =
        engine === 'codex' || engine === 'claude'
          ? h('img', {
              src: iconSrcForEngine(engine),
              width: 14,
              height: 14,
              alt: '',
              'aria-hidden': true,
              style: { borderRadius: 3, flex: 'none', display: 'block' },
            })
          : icon

      const row = (label, control) => h('div', { style: styles.row }, h('span', { style: styles.label }, label), control)

      const effortDisabled = currentGroup === undefined || currentGroup.efforts.length === 0
      const modelOptions = [
        { value: 'follow', label: `跟随 ${engineTitle} 当前选择`, dividerAfter: true },
        ...groups.map((group) => ({ value: group.base, label: group.label })),
      ]
      const effortOptions = effortDisabled
        ? []
        : [
            ...(currentEffort === null ? [{ value: '', label: '（未指定）' }] : []),
            ...currentGroup.efforts.map((item) => ({
              value: item.value,
              label: EFFORT_LABEL[item.value] ?? item.value,
            })),
          ]
      const effortPlaceholder = model === 'follow' ? `跟随 ${engineTitle} 当前选择` : '该模型无强度变体'
      const cliModelSelectOptions = [
        { value: 'follow', label: `跟随 ${engineTitle} 默认`, dividerAfter: true },
        ...cliModelList.map((item) => ({ value: item.id, label: item.label || item.id })),
      ]
      if (engineModel !== 'follow' && !cliModelList.some((item) => item.id === engineModel)) {
        cliModelSelectOptions.push({ value: engineModel, label: `${engineModel}（当前自定义）` })
      }
      cliModelSelectOptions.push({ value: '__custom__', label: '自定义模型 ID…' })
      const showCliModelSelect = (engine === 'codex' || engine === 'claude') && hasCliModelList && !manualModel
      const quotaNoteStyle = {
        padding: '8px 10px',
        borderRadius: 8,
        border: `1px solid ${tokens.line}`,
        background: tokens.field,
        color: tokens.faint,
        fontSize: 11,
      }
      const chooseCliModel = (next) => {
        if (next === '__custom__') {
          setOpenSelectId(null)
          setCliModelDraft(engineModel === 'follow' ? '' : engineModel)
          setError('')
          setManualModel(true)
          return
        }
        if (next === engineModel) return
        const item = next === 'follow' ? null : cliModelList.find((modelItem) => modelItem.id === next)
        const nextEfforts = item && Array.isArray(item.efforts) ? item.efforts : []
        const patch = { [engineModelField]: next }
        if (engineEffort !== 'follow' && nextEfforts.length > 0 && !nextEfforts.includes(engineEffort)) {
          patch[engineEffortField] = 'follow'
        }
        void save(patch)
      }

      const panel = open
        ? h(
            'div',
            {
              ref: panelRef,
              'data-antigravity-panel': 'true',
              role: 'dialog',
              'aria-label': `${engineTitle} 子代理设置`,
              className: LIVE_SCROLL_CLASS,
              style: anchor
                ? {
                    ...styles.panel,
                    left: anchor.left,
                    width: anchor.width,
                    maxHeight: anchor.maxHeight,
                    ...(typeof anchor.top === 'number' ? { top: anchor.top } : { bottom: anchor.bottom }),
                  }
                : { ...styles.panel, left: 8, bottom: 120 },
            },
            h(
              'div',
              { style: styles.panelHead },
              h('span', { style: { ...styles.panelTitle, display: 'inline-flex', alignItems: 'center', gap: 6 } }, engineIcon, `${engineTitle} 子代理`),
              h(
                'button',
                {
                  type: 'button',
                  className: 'agy-ctrl-btn',
                  style: styles.closeBtn,
                  'aria-label': '关闭',
                  onClick: () => setOpen(false),
                },
                '×',
              ),
            ),
            row(
              '启用',
              h(
                'button',
                {
                  type: 'button',
                  role: 'switch',
                  'aria-checked': enabled,
                  'aria-label': `启用 ${engineTitle} 子代理`,
                  style: {
                    ...styles.switchTrack,
                    background: enabled ? tokens.accent : tokens.field,
                    borderColor: enabled ? tokens.accent : tokens.line,
                  },
                  onClick: () => {
                    const next = !enabled
                    void save({ enabled: next }).then((ok) => {
                      // 切换开关也查额度，同样吃 10 分钟缓存（最近一次查询到现在不满 10 分钟就不重查）。
                      if (ok) void loadQuota({ maxAgeMs: 10 * 60 * 1000 })
                    })
                  },
                },
                h('span', {
                  style: {
                    ...styles.switchKnob,
                    left: enabled ? 20 : 2,
                    background: enabled ? tokens.thumb : tokens.sub,
                  },
                }),
              ),
            ),
            row(
              '引擎',
              h(
                'div',
                {
                  role: 'radiogroup',
                  'aria-label': '子代理引擎',
                  style: {
                    display: 'grid',
                    gridTemplateColumns: `repeat(${engines.length}, minmax(0, 1fr))`,
                    gap: 2,
                    height: 28,
                    padding: 2,
                    boxSizing: 'border-box',
                    borderRadius: 8,
                    border: `1px solid ${tokens.line}`,
                    background: tokens.field,
                  },
                },
                engines.map((item) => {
                  const selected = engine === item.id
                  const available = engineAvailability[item.id] !== false
                  return h(
                    'button',
                    {
                      key: item.id,
                      type: 'button',
                      role: 'radio',
                      'aria-checked': selected,
                      tabIndex: selected ? 0 : -1,
                      className: 'agy-seg-btn',
                      title: `${item.description}${available ? '' : '（未找到本机 CLI）'}`,
                      onClick: () => {
                        if (!selected) {
                          void save({ engine: item.id }).then((ok) => {
                            if (ok) void loadQuota({ maxAgeMs: 10 * 60 * 1000 })
                          })
                        }
                      },
                      style: {
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        height: 22,
                        padding: 0,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderStyle: 'solid',
                        borderColor: selected ? tokens.panelLine : 'transparent',
                        background: selected ? tokens.panel : 'transparent',
                        color: selected ? tokens.text : tokens.sub,
                        font: 'inherit',
                        fontSize: 12,
                        fontWeight: selected ? 600 : 400,
                        cursor: 'pointer',
                        boxShadow: selected ? '0 1px 2px rgba(0,0,0,0.18)' : 'none',
                      },
                    },
                    h('span', {
                      style: {
                        width: 5,
                        height: 5,
                        borderRadius: 3,
                        flex: 'none',
                        background: available ? (selected ? tokens.accent : tokens.faint) : tokens.danger,
                      },
                    }),
                    item.label,
                  )
                }),
              ),
            ),
            row(
              '权限',
              h(PermissionSegmented, {
                value: permission,
                onChange: (next) => void save({ permission: next }),
              }),
            ),
            h(
              'div',
              {
                style: {
                  ...styles.hint,
                  color: permission === 'allow' ? tokens.warn : tokens.faint,
                  marginTop: -4,
                  paddingLeft: 74,
                },
              },
              '放行后子代理可以在无确认的情况下执行命令与写文件。',
            ),
            row(
              '模型',
              engine === 'antigravity'
                ? h(CustomSelect, {
                    id: 'model',
                    value: model === 'follow' ? 'follow' : currentBase,
                    options: modelOptions,
                    placeholder: model === 'follow' ? `跟随 ${engineTitle} 当前选择` : model,
                    ariaLabel: `${engineTitle} 模型`,
                    open: openSelectId === 'model',
                    onOpenChange: (next) => setOpenSelectId(next ? 'model' : null),
                    onChange: chooseBase,
                    minWidth: 218,
                  })
                : showCliModelSelect
                  ? h(CustomSelect, {
                      id: 'model',
                      value: engineModel,
                      options: cliModelSelectOptions,
                      placeholder: engineModel === 'follow' ? `跟随 ${engineTitle} 默认` : engineModel,
                      ariaLabel: `${engineTitle} 模型`,
                      open: openSelectId === 'model',
                      onOpenChange: (next) => setOpenSelectId(next ? 'model' : null),
                      onChange: chooseCliModel,
                      minWidth: 218,
                    })
                  : h('input', {
                      type: 'text',
                      value: cliModelDraft,
                      placeholder: hasCliModelList ? '自定义模型 ID，留空跟随引擎默认' : '留空跟随引擎默认',
                      spellCheck: false,
                      autoFocus: manualModel,
                      'aria-label': `${engineTitle} 模型 ID`,
                      title: cliModelResponse && cliModelResponse.error ? String(cliModelResponse.error) : undefined,
                      className: 'agy-textarea',
                      style: {
                        ...styles.control,
                        boxSizing: 'border-box',
                        padding: '0 8px',
                        font: 'inherit',
                        cursor: 'text',
                      },
                      onChange: (event) => {
                        setCliModelDraft(event.target.value)
                        setError('')
                      },
                      onBlur: commitCliModel,
                      onKeyDown: (event) => {
                        if (event.key === 'Escape') {
                          event.preventDefault()
                          event.stopPropagation()
                          setManualModel(false)
                          setCliModelDraft(engineModel === 'follow' ? '' : engineModel)
                          return
                        }
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          event.currentTarget.blur()
                        }
                      },
                    }),
            ),
            row(
              '思考强度',
              engine === 'antigravity'
                ? h(CustomSelect, {
                    id: 'effort',
                    value: effortDisabled ? '' : currentEffort ?? '',
                    options: effortOptions,
                    placeholder: effortPlaceholder,
                    disabled: effortDisabled,
                    ariaLabel: `${engineTitle} 思考强度`,
                    open: openSelectId === 'effort',
                    onOpenChange: (next) => setOpenSelectId(next ? 'effort' : null),
                    onChange: (next) => {
                      if (currentGroup === undefined || next === '') return
                      void save({ model: `${currentGroup.base}-${next}` })
                    },
                    minWidth: 208,
                  })
                : h(CustomSelect, {
                    id: 'effort',
                    value: engineEffort,
                    options: engineEffortSelectOptions,
                    ariaLabel: `${engineTitle} 思考强度`,
                    open: openSelectId === 'effort',
                    onOpenChange: (next) => setOpenSelectId(next ? 'effort' : null),
                    onChange: (next) => void save({ [engineEffortField]: next }),
                    minWidth: 208,
                  }),
            ),
            h(
              'div',
              {
                style: {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  minWidth: 0,
                  paddingTop: 10,
                  borderTop: `1px solid ${tokens.line}`,
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
                h('span', { style: styles.label }, '调用倾向'),
                h(
                  'button',
                  {
                    type: 'button',
                    disabled: !promptReady,
                    'aria-pressed': shownPromptPreset === 'custom',
                    className: 'agy-custom-pill',
                    title:
                      shownPromptPreset === 'custom'
                        ? '切回上一个预设档位'
                        : savedCustomClean !== ''
                          ? '使用已保存的自定义提示词'
                          : '用自定义提示词替代预设文案',
                    style: {
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      height: 22,
                      padding: '0 9px',
                      borderRadius: 999,
                      border: `1px solid ${shownPromptPreset === 'custom' ? tokens.accent : tokens.line}`,
                      background:
                        shownPromptPreset === 'custom'
                          ? 'color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent)'
                          : 'transparent',
                      color: shownPromptPreset === 'custom' ? tokens.accent : tokens.sub,
                      fontSize: 11,
                      lineHeight: '20px',
                      fontFamily: 'inherit',
                      cursor: promptReady ? 'pointer' : 'default',
                      opacity: promptReady ? 1 : 0.45,
                      whiteSpace: 'nowrap',
                    },
                    onClick: toggleCustomPrompt,
                  },
                  savedCustomClean !== '' || promptHasUnsaved
                    ? h('span', {
                        style: {
                          width: 5,
                          height: 5,
                          borderRadius: 3,
                          flex: 'none',
                          background: promptHasUnsaved ? tokens.warn : tokens.accent,
                        },
                      })
                    : null,
                  '自定义',
                ),
              ),
              promptReady
                ? h(
                    React.Fragment,
                    null,
                    h(
                      'div',
                      { style: { position: 'relative', display: 'flex', alignItems: 'center', height: 24, marginTop: 2 } },
                      h(
                        'div',
                        {
                          'aria-hidden': true,
                          style: {
                            position: 'absolute',
                            left: 7,
                            right: 7,
                            top: '50%',
                            height: 4,
                            transform: 'translateY(-50%)',
                            borderRadius: 2,
                            background: tokens.line,
                            pointerEvents: 'none',
                          },
                        },
                        h('div', {
                          style: {
                            position: 'absolute',
                            left: 0,
                            top: 0,
                            bottom: 0,
                            width: sliderDimmed ? '0%' : `${(displaySliderIndex / 3) * 100}%`,
                            borderRadius: 2,
                            background: tokens.accent,
                            opacity: sliderDimmed ? 0 : 1,
                            transition: dragIndex !== null ? 'none' : 'width 140ms ease, opacity 140ms ease',
                          },
                        }),
                        SLIDER_PRESET_IDS.map((id, index) => {
                          const reached = !sliderDimmed && index <= displaySliderIndex
                          return h('span', {
                            key: id,
                            style: {
                              position: 'absolute',
                              left: `${(index / 3) * 100}%`,
                              top: '50%',
                              width: 6,
                              height: 6,
                              boxSizing: 'border-box',
                              borderRadius: 3,
                              transform: 'translate(-50%, -50%)',
                              background: reached ? tokens.accent : tokens.panel,
                              border: reached ? 'none' : `1.5px solid ${tokens.panelLine}`,
                              opacity: sliderDimmed ? 0.45 : 1,
                              transition: 'background 140ms ease, opacity 140ms ease',
                            },
                          })
                        }),
                      ),
                      h('input', {
                        ref: rangeRef,
                        type: 'range',
                        className: `agy-range${sliderDimmed ? ' is-custom' : ''}`,
                        min: 0,
                        max: SLIDER_PRESET_IDS.length - 1,
                        step: 1,
                        value: displaySliderIndex,
                        disabled: !promptReady,
                        'aria-label': `${engineTitle} 调用倾向`,
                        'aria-valuetext': sliderValueText,
                        onChange: onSliderChange,
                        onPointerDown: onSliderPointerDown,
                        style: { width: '100%' },
                      }),
                    ),
                    h(
                      'div',
                      { style: { position: 'relative', height: 18, marginTop: 2 } },
                      SLIDER_PRESET_IDS.map((id, index) => {
                        const isActive = !sliderDimmed && index === displaySliderIndex
                        const labelStyle = {
                          position: 'absolute',
                          top: 0,
                          padding: '2px 0',
                          border: 'none',
                          background: 'transparent',
                          fontFamily: 'inherit',
                          fontSize: 11,
                          lineHeight: '14px',
                          cursor: 'pointer',
                          color: isActive ? tokens.text : tokens.faint,
                          fontWeight: isActive ? 600 : 400,
                          whiteSpace: 'nowrap',
                        }
                        if (index === 0) {
                          labelStyle.left = 0
                          labelStyle.textAlign = 'left'
                        } else if (index === SLIDER_PRESET_IDS.length - 1) {
                          labelStyle.right = 0
                          labelStyle.textAlign = 'right'
                        } else {
                          labelStyle.left = `calc(7px + (100% - 14px) * ${index / (SLIDER_PRESET_IDS.length - 1)})`
                          labelStyle.transform = 'translateX(-50%)'
                        }
                        return h(
                          'button',
                          {
                            key: id,
                            type: 'button',
                            className: 'agy-stop-label',
                            disabled: !promptReady,
                            style: labelStyle,
                            onClick: () => {
                              if (shownPromptPreset !== id) selectPromptPreset(id)
                            },
                          },
                          SLIDER_SHORT_LABEL[id] || id,
                        )
                      }),
                    ),
                  )
                : h('div', { style: styles.hint }, '加载中…'),
              sliderDescription ? h('div', { style: styles.hint }, sliderDescription) : null,
              promptReady
                ? h(
                    'div',
                    { style: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 } },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'agy-ctrl-btn',
                        'aria-expanded': promptExpanded,
                        'aria-controls': 'agy-prompt-collapsible',
                        onClick: () => setPromptExpanded((value) => !value),
                        style: {
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          width: '100%',
                          boxSizing: 'border-box',
                          height: 28,
                          padding: '0 9px',
                          borderRadius: 8,
                          border: `1px solid ${tokens.line}`,
                          background: 'transparent',
                          color: tokens.sub,
                          font: 'inherit',
                          fontSize: 11.5,
                          cursor: 'pointer',
                          textAlign: 'left',
                        },
                      },
                      h(
                        'span',
                        { style: { display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                        h(
                          'span',
                          {
                            'aria-hidden': true,
                            style: {
                              display: 'inline-block',
                              width: 10,
                              fontSize: 9,
                              color: tokens.faint,
                              transform: promptExpanded ? 'rotate(90deg)' : 'none',
                              transition: 'transform 120ms ease',
                            },
                          },
                          '▸',
                        ),
                        h('span', null, '注入的提示词'),
                        h(
                          'span',
                          { style: { color: tokens.faint, fontSize: 10.5, fontWeight: 400 } },
                          shownPromptPreset === 'custom' ? '可编辑' : '只读',
                        ),
                      ),
                      h(
                        'span',
                        { style: { color: tokens.faint, fontSize: 10.5, fontWeight: 400, flex: 'none' } },
                        promptExpanded ? '收起' : '展开',
                      ),
                    ),
                    h(
                      'div',
                      {
                        id: 'agy-prompt-collapsible',
                        style: {
                          display: promptExpanded ? 'flex' : 'none',
                          flexDirection: 'column',
                          gap: 6,
                          minWidth: 0,
                        },
                      },
                      shownPromptPreset === 'custom'
                        ? [
                            h('textarea', {
                              key: 'custom-prompt',
                              className: 'agy-textarea agy-live-scroll',
                              value: promptDraft,
                              rows: 6,
                              spellCheck: false,
                              'aria-label': '自定义调用提示词',
                              placeholder: `写清主模型什么时候应该调用 ${engineTitle}、怎么分工（Ctrl+Enter 保存）`,
                              style: {
                                boxSizing: 'border-box',
                                width: '100%',
                                minHeight: 96,
                                maxHeight: 220,
                                resize: 'vertical',
                                padding: '6px 8px',
                                borderRadius: 8,
                                border: `1px solid ${promptTooLong ? tokens.danger : tokens.line}`,
                                background: tokens.field,
                                color: tokens.text,
                                font: '11.5px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
                              },
                              onChange: (event) => {
                                promptDirtyRef.current = true
                                setPromptDraft(event.target.value)
                                setPromptDirty(true)
                                setError('')
                              },
                              onKeyDown: (event) => {
                                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                                  event.preventDefault()
                                  void saveCustomPrompt()
                                }
                              },
                            }),
                            h(
                              'div',
                              { key: 'custom-actions', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                              h(
                                'span',
                                { style: { color: promptTooLong ? tokens.danger : tokens.faint, fontSize: 10.5, fontVariantNumeric: 'tabular-nums' } },
                                `${promptDraftClean.length} / ${maxPromptLength}${promptHasUnsaved ? ' · 未保存' : ' · 已保存'}`,
                              ),
                              h(
                                'div',
                                { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                                h(
                                  'button',
                                  {
                                    type: 'button',
                                    className: 'agy-ctrl-btn',
                                    style: { ...styles.refreshBtn, height: 22, padding: '0 8px', fontSize: 10.5 },
                                    onClick: fillDefaultPrompt,
                                  },
                                  '填入默认',
                                ),
                                h(
                                  'button',
                                  {
                                    type: 'button',
                                    className: 'agy-ctrl-btn agy-save-btn',
                                    disabled: !canSavePrompt,
                                    style: {
                                      ...styles.refreshBtn,
                                      height: 22,
                                      padding: '0 10px',
                                      fontSize: 10.5,
                                      ...(canSavePrompt
                                        ? {
                                            borderColor: tokens.accent,
                                            color: tokens.accent,
                                            background: 'color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent)',
                                          }
                                        : { opacity: 0.5, cursor: 'default' }),
                                    },
                                    onClick: () => void saveCustomPrompt(),
                                  },
                                  savingPrompt ? '保存中…' : '保存',
                                ),
                              ),
                            ),
                            promptEmpty && promptHasUnsaved
                              ? h('span', { key: 'custom-empty', style: { ...styles.hint, color: tokens.danger } }, '提示词不能为空。')
                              : promptTooLong
                                ? h('span', { key: 'custom-long', style: { ...styles.hint, color: tokens.danger } }, `超过 ${maxPromptLength} 字上限，请精简后再保存。`)
                                : null,
                          ]
                        : h('textarea', {
                            key: 'readonly-prompt',
                            className: 'agy-textarea agy-live-scroll',
                            value: collapsiblePromptText,
                            rows: 6,
                            readOnly: true,
                            spellCheck: false,
                            'aria-label': '当前档位注入的提示词（只读）',
                            title: '预设档位的提示词只读；切到「自定义」可编辑自己的版本',
                            style: {
                              boxSizing: 'border-box',
                              width: '100%',
                              minHeight: 96,
                              maxHeight: 220,
                              resize: 'vertical',
                              padding: '6px 8px',
                              borderRadius: 8,
                              border: `1px solid ${tokens.line}`,
                              background: tokens.field,
                              color: tokens.text,
                              font: '11.5px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
                              cursor: 'default',
                            },
                          }),
                    ),
                  )
                : null,
            ),
            h(
              'div',
              {
                style: {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  minWidth: 0,
                  paddingTop: 10,
                  borderTop: `1px solid ${tokens.line}`,
                },
              },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
                h('span', { style: styles.label }, '额度'),
                enabled
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'agy-ctrl-btn',
                        style: {
                          ...styles.refreshBtn,
                          height: 20,
                          padding: '0 8px',
                          fontSize: 10.5,
                          color: tokens.sub,
                          opacity: quotaLoading ? 0.55 : 1,
                          cursor: quotaLoading ? 'default' : 'pointer',
                        },
                        disabled: quotaLoading,
                        title: `强制重新查询 ${engineTitle} 额度`,
                        onClick: () => void loadQuota({ force: true }),
                      },
                      quotaLoading ? '刷新中…' : '刷新',
                    )
                  : null,
              ),
              enabled !== true
                ? h('div', { style: quotaNoteStyle }, '插件已关闭，不检查')
                : engine !== 'antigravity'
                  ? quota !== null && quota.mode !== 'unknown' && quota.notChecked !== true
                    ? h(GenericQuotaCard, { quota, engineTitle })
                    : quotaLoading
                      ? h('div', { style: quotaNoteStyle }, '检查中…')
                      : h('div', { style: quotaNoteStyle }, '未检查，点「刷新」')
                : quota !== null && quota.quota !== null
                  ? h(
                      'div',
                      { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } },
                      h(
                        'div',
                        {
                          style: {
                            borderRadius: 8,
                            border: `1px solid ${tokens.line}`,
                            background: tokens.field,
                            overflow: 'hidden',
                          },
                        },
                        ['gemini', 'claude']
                          .filter((key) => Boolean(quota.quota[key]))
                          .map((key, index) => {
                            const group = quota.quota[key]
                            const level = quota.levels ? quota.levels[key] : 'unknown'
                            const active = quota.group === key
                            const dotColor = DOT_COLOR[level] ?? tokens.faint
                            const weeklyVal = group.weekly?.remaining
                            const fiveVal = group.fiveHour?.remaining
                            const weeklyPct =
                              typeof weeklyVal === 'number' && Number.isFinite(weeklyVal)
                                ? Math.max(0, Math.min(100, Math.floor(weeklyVal * 100)))
                                : 0
                            const fivePct =
                              typeof fiveVal === 'number' && Number.isFinite(fiveVal)
                                ? Math.max(0, Math.min(100, Math.floor(fiveVal * 100)))
                                : 0
                            const weeklyReset = formatResetTime(group.weekly?.resetAt)
                            const fiveReset = resetClock(group.fiveHour?.resetAt)
                            const fiveUsedPct = usedPercentOf(group.fiveHour)
                            const metrics = [
                              { id: 'weekly', label: '周', value: weeklyVal, pct: weeklyPct, reset: weeklyReset },
                              {
                                id: 'fiveHour',
                                label: '5h',
                                value: fiveVal,
                                pct: fivePct,
                                reset: fiveReset,
                                used: fiveUsedPct,
                              },
                            ]
                            return h(
                              'div',
                              {
                                key,
                                title: active ? '当前模型所属额度组' : undefined,
                                style: {
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 6,
                                  padding: '7px 10px',
                                  background: active ? tokens.hover : 'transparent',
                                  borderTop: index > 0 ? `1px solid ${tokens.line}` : 'none',
                                  boxShadow: active ? `inset 2px 0 0 ${tokens.accent}` : 'none',
                                },
                              },
                              h(
                                'div',
                                {
                                  style: {
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 6,
                                  },
                                },
                                h(
                                  'div',
                                  { style: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                                  h('span', {
                                    style: {
                                      width: 6,
                                      height: 6,
                                      borderRadius: 3,
                                      background: dotColor,
                                      flex: 'none',
                                    },
                                  }),
                                  h(
                                    'span',
                                    {
                                      style: {
                                        fontSize: 11.5,
                                        fontWeight: active ? 600 : 500,
                                        color: active ? tokens.text : tokens.sub,
                                        lineHeight: 1.2,
                                      },
                                    },
                                    key === 'gemini' ? 'Gemini' : 'Claude',
                                  ),
                                ),
                                active
                                  ? h(
                                      'span',
                                      {
                                        style: {
                                          fontSize: 9.5,
                                          lineHeight: '14px',
                                          padding: '0 5px',
                                          borderRadius: 4,
                                          border: `1px solid ${tokens.line}`,
                                          background: tokens.panel,
                                          color: tokens.accent,
                                          flex: 'none',
                                        },
                                      },
                                      '当前',
                                    )
                                  : null,
                              ),
                              h(
                                'div',
                                {
                                  style: {
                                    display: 'grid',
                                    gridTemplateColumns: '1fr 1fr',
                                    minWidth: 0,
                                  },
                                },
                                metrics.map((metric, mIdx) =>
                                  h(
                                    'div',
                                    {
                                      key: metric.id,
                                      style: {
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 3,
                                        minWidth: 0,
                                        paddingRight: mIdx === 0 ? 9 : 0,
                                        paddingLeft: mIdx === 1 ? 9 : 0,
                                        borderLeft: mIdx === 1 ? `1px solid ${tokens.line}` : 'none',
                                      },
                                    },
                                    h(
                                      'div',
                                      {
                                        style: {
                                          display: 'flex',
                                          alignItems: 'baseline',
                                          justifyContent: 'space-between',
                                          gap: 4,
                                        },
                                      },
                                      h(
                                        'span',
                                        { style: { fontSize: 10.5, color: tokens.faint, lineHeight: 1.2 } },
                                        metric.label,
                                      ),
                                      h(
                                        'span',
                                        {
                                          style: {
                                            fontSize: 12.5,
                                            fontWeight: 600,
                                            lineHeight: 1.15,
                                            fontVariantNumeric: 'tabular-nums',
                                            color: active ? tokens.text : tokens.sub,
                                          },
                                        },
                                        formatPercent(metric.value),
                                      ),
                                    ),
                                    h(
                                      'div',
                                      {
                                        style: {
                                          height: 3,
                                          borderRadius: 2,
                                          background: tokens.line,
                                          overflow: 'hidden',
                                        },
                                      },
                                      h('div', {
                                        style: {
                                          height: '100%',
                                          width: `${metric.pct}%`,
                                          borderRadius: 2,
                                          background: dotColor,
                                          opacity: active ? 1 : 0.55,
                                        },
                                      }),
                                    ),
                                    metric.used !== null && metric.used !== undefined
                                      ? h(
                                          'span',
                                          {
                                            style: {
                                              fontSize: 9.5,
                                              lineHeight: 1.2,
                                              color: tokens.faint,
                                              fontVariantNumeric: 'tabular-nums',
                                              whiteSpace: 'nowrap',
                                              overflow: 'hidden',
                                              textOverflow: 'ellipsis',
                                            },
                                          },
                                          `已用 ${metric.used}%${metric.reset !== '' ? ` · 重置 ${metric.reset}` : ''}`,
                                        )
                                      : metric.reset !== ''
                                      ? h(
                                          'span',
                                          {
                                            style: {
                                              fontSize: 9.5,
                                              lineHeight: 1.2,
                                              color: tokens.faint,
                                              fontVariantNumeric: 'tabular-nums',
                                              whiteSpace: 'nowrap',
                                              overflow: 'hidden',
                                              textOverflow: 'ellipsis',
                                            },
                                          },
                                          `重置 ${metric.reset}`,
                                        )
                                      : null,
                                  ),
                                ),
                              ),
                            )
                          }),
                      ),
                      quota.error || quota.checkedAt
                        ? h(
                            'div',
                            {
                              style: {
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                flexWrap: 'wrap',
                                gap: '2px 8px',
                                padding: '0 2px',
                              },
                            },
                            quota.error
                              ? h(
                                  'span',
                                  { style: { color: tokens.warn, fontSize: 10, lineHeight: 1.3 } },
                                  '上次刷新失败，显示的是旧值',
                                )
                              : null,
                            quota.checkedAt
                              ? h(
                                  'span',
                                  {
                                    style: {
                                      color: tokens.faint,
                                      fontSize: 10,
                                      lineHeight: 1.3,
                                      fontVariantNumeric: 'tabular-nums',
                                      marginLeft: 'auto',
                                    },
                                  },
                                  `最近刷新 ${formatClock(quota.checkedAt)}`,
                                )
                              : null,
                          )
                        : null,
                    )
                  : quotaLoading
                    ? h(
                        'div',
                        {
                          style: {
                            padding: '8px 10px',
                            borderRadius: 8,
                            border: `1px solid ${tokens.line}`,
                            background: tokens.field,
                            color: tokens.faint,
                            fontSize: 11,
                          },
                        },
                        '检查中…',
                      )
                    : quota === null || quota.notChecked === true
                      ? h(
                          'div',
                          {
                            style: {
                              padding: '8px 10px',
                              borderRadius: 8,
                              border: `1px solid ${tokens.line}`,
                              background: tokens.field,
                              color: tokens.faint,
                              fontSize: 11,
                            },
                          },
                          '未检查，点「刷新」',
                        )
                      : h(
                          'div',
                          {
                            style: {
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 3,
                              padding: '8px 10px',
                              borderRadius: 8,
                              border: `1px solid ${tokens.line}`,
                              background: tokens.field,
                            },
                          },
                          h('span', { style: { color: tokens.sub, fontSize: 11 } }, '额度未知（查询失败）'),
                          quota.error
                            ? h(
                                'span',
                                {
                                  style: {
                                    color: tokens.warn,
                                    fontSize: 10,
                                    wordBreak: 'break-all',
                                    lineHeight: 1.4,
                                  },
                                  title: String(quota.error),
                                },
                                String(quota.error).slice(0, 160),
                              )
                            : null,
                        ),
            ),
            row(
              '累计',
              h(
                'span',
                { style: { color: tokens.faint, fontSize: 11, textAlign: 'right' } },
                usage !== null && usage.runs > 0
                  ? `${usage.runs} 次运行 · ${formatTokens(usage.tokens)} token${fiveHourUsedPct === null ? '' : ` · 5h 已用 ${fiveHourUsedPct}%`}`
                  : '还没有运行过',
              ),
            ),
            h(
              'div',
              { style: styles.foot },
              h(
                'span',
                { style: styles.footText },
                engine === 'antigravity'
                  ? `${groups.length} 个模型 · ${models.length} 个变体`
                  : cliModelsLoading
                    ? '正在读取模型列表…'
                    : hasCliModelList
                      ? `${cliModelList.length} 个模型${cliModelResponse && cliModelResponse.error ? ' · 刷新失败，显示旧列表' : ''}`
                      : cliModelResponse && cliModelResponse.error
                        ? '模型列表读取失败，可手动输入模型 ID'
                        : '正在读取模型列表…',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'agy-ctrl-btn',
                  style: styles.refreshBtn,
                  disabled: engine === 'antigravity' ? refreshing : cliModelsLoading,
                  onClick: async () => {
                    if (engine === 'antigravity') {
                      setRefreshing(true)
                      await save({ refreshModels: true })
                      setRefreshing(false)
                    } else {
                      await loadUniqueModels(engine, { force: true })
                    }
                  },
                },
                engine === 'antigravity'
                  ? refreshing
                    ? '刷新中…'
                    : '从 agy 刷新'
                  : cliModelsLoading
                    ? '刷新中…'
                    : '刷新模型',
              ),
            ),
            runs.length === 0
              ? null
              : h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      paddingTop: 8,
                      borderTop: `1px solid ${tokens.line}`,
                    },
                  },
                  h('span', { style: styles.footText }, `运行中 ${runs.length}`),
                  ...runs.map((run) =>
                    h(
                      'div',
                      {
                        key: run.id,
                        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
                      },
                      h(
                        'span',
                        {
                          style: {
                            color: tokens.text,
                            fontSize: 11,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          },
                        },
                        run.name || run.id,
                      ),
                      h(
                        'button',
                        { type: 'button', style: styles.refreshBtn, onClick: () => killRun(run.id) },
                        '终止',
                      ),
                    ),
                  ),
                ),
            error === '' ? null : h('div', { style: styles.error }, error),
          )
        : null

      const showStats = hovered || flash
      const statsText = [
        usage === null ? '' : usage.runs > 0 ? `${usage.runs} 次 · ${formatTokens(usage.tokens)} token` : '还没有运行过',
        fiveHourUsedPct === null ? '' : `5h 已用 ${fiveHourUsedPct}%`,
      ]
        .filter((part) => part !== '')
        .join(' · ')

      return h(
        'div',
        { style: styles.wrap },
        h(
          'button',
          {
            type: 'button',
            ref: triggerRef,
            style: styles.trigger,
            title:
              (enabled
                ? `${engineTitle} 子代理：已启用${engine !== 'antigravity' && !engineAvailable ? '（未找到本机 CLI）' : ''}`
                : `${engineTitle} 子代理：已关闭（调用会提示未开启并交回主会话）`) +
              (engine === 'antigravity' && currentQuotaGroup !== null
                ? `｜额度 ${quota.group === 'gemini' ? 'Gemini' : 'Claude'} 周剩余 ${formatPercent(currentQuotaGroup.weekly?.remaining)} · 5h 剩余 ${formatPercent(currentQuotaGroup.fiveHour?.remaining)}${fiveHourUsedPct === null ? '' : `（已用 ${fiveHourUsedPct}%）`}`
                : '') +
              (usage !== null && usage.runs > 0
                ? `｜累计 ${usage.runs} 次 · ${formatTokens(usage.tokens)} token`
                : ''),
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            'aria-label': `${engineTitle} 子代理`,
            onClick: toggle,
            onMouseEnter: () => setHovered(true),
            onMouseLeave: () => setHovered(false),
          },
          engineIcon,
          h('span', {
            title:
              engine !== 'antigravity'
                ? enabled
                  ? !engineAvailable
                    ? `${engineTitle} CLI 未找到`
                    : quota && (quota.mode === 'balance' || quota.mode === 'buckets') && typeof quota.level === 'string'
                      ? quota.level === 'red'
                        ? '额度不足'
                        : quota.level === 'yellow'
                          ? '额度偏低'
                          : '额度充足'
                      : `${engineTitle} CLI 已就绪`
                  : '已关闭'
                : dotState === 'gray'
                  ? enabled
                    ? '额度未知'
                    : '已关闭'
                  : dotState === 'red'
                    ? '额度不足，运行会被拦下'
                    : dotState === 'yellow'
                      ? '额度偏低'
                      : '额度充足',
            style: {
              ...styles.dot,
              background: DOT_COLOR[dotState] ?? tokens.faint,
              boxShadow:
                dotState === 'red'
                  ? '0 0 6px color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, transparent)'
                  : dotState === 'yellow'
                    ? '0 0 6px color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, transparent)'
                    : dotState === 'green'
                      ? '0 0 6px color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, transparent)'
                      : 'none',
              opacity: dotState === 'gray' ? 0.55 : 1,
            },
          }),
          h(
            'span',
            {
              style: {
                ...styles.statsWrap,
                maxWidth: showStats && statsText !== '' ? 260 : 0,
                opacity: showStats && statsText !== '' ? 1 : 0,
                marginLeft: showStats && statsText !== '' ? 2 : 0,
              },
              'aria-hidden': !showStats,
            },
            statsText,
          ),
        ),
        panel,
      )
    }

    function resultTextOf(block) {
      if (!block || !Array.isArray(block.content)) return null
      const parts = []
      for (const item of block.content) {
        if (item && item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
        else if (item) parts.push(JSON.stringify(item))
      }
      return parts.join('\n').trim() || null
    }

    /** 运行结束的内部信号：工具卡片发，输入框控件收，用来刷新累计用量。 */
    const runBus = new EventTarget()
    const RUN_FINISHED = 'antigravity-run-finished'

    const LIVE_TAG_COLOR = {
      思考: tokens.faint,
      工具: tokens.accent,
      状态: tokens.sub,
      权限: tokens.warn,
      用量: tokens.faint,
      计划: tokens.sub,
      续接: tokens.sub,
      启动: tokens.sub,
      退出: tokens.faint,
      错误: tokens.danger,
      警告: tokens.danger,
    }

    /** 拆出 `HH:MM:SS [标签] 内容`；格式不符时整行当正文。 */
    function splitLiveLine(line) {
      const match = /^(\d{2}:\d{2}:\d{2}) \[([^\]]+)\] ([\s\S]*)$/.exec(String(line ?? ''))
      if (match === null) return { time: '', tag: '', text: String(line ?? '') }
      return { time: match[1], tag: match[2], text: match[3].replace(/ \[run:[a-z0-9]{6,16}\]$/, '') }
    }

    /**
     * 本次运行的启动时刻（毫秒）：取日志里最后一条 `HH:MM:SS [启动]`。
     *
     * 耗时的基准不能存在组件实例上——宿主重渲染工具卡片时会重建子树，ref 跟着归零，
     * 计时就从 0 重来一遍。日志里的 [启动] 时刻是这轮运行自己的锚点，卡片重建后
     * 重新拉一遍日志就能取回同一个值，计时自然接得上。
     * 日志只有时分秒：解析出的时刻比现在还晚（差 60s 以上）就判成前一天，跨午夜不会跳。
     */
    function startMsFromLines(lines) {
      let clock = ''
      for (const line of lines) {
        const match = /^(\d{2}):(\d{2}):(\d{2}) \[启动\]/.exec(String(line ?? ''))
        if (match !== null) clock = `${match[1]}:${match[2]}:${match[3]}`
      }
      if (clock === '') return null
      const [hour, minute, second] = clock.split(':').map(Number)
      const now = new Date()
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, second).getTime()
      return at > Date.now() + 60_000 ? at - 86_400_000 : at
    }

    function formatTokens(value) {
      if (!Number.isFinite(value) || value <= 0) return '0'
      // 四舍五入到 1.00M 的边界也归 M，避免出现「1000.0k」。
      if (value >= 999_950) return `${(value / 1_000_000).toFixed(2)}M`
      if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
      return String(Math.round(value))
    }

    /** 5 小时额度的已用百分比（0–100）：由剩余比例换算，数据缺失时为 null。 */
    function usedPercentOf(bucket) {
      const remaining = bucket?.remaining
      if (typeof remaining !== 'number' || !Number.isFinite(remaining)) return null
      return Math.round(Math.max(0, Math.min(1, 1 - remaining)) * 100)
    }

    function splitTableRow(line) {
      return line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim())
    }

    /** 行内元素：粗体、行内代码、链接。链接只显示文字，不跳转。 */
    function renderInline(text, keyPrefix) {
      const source = String(text ?? '')
      const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g
      const parts = []
      let last = 0
      let index = 0
      let match
      while ((match = pattern.exec(source)) !== null) {
        if (match.index > last) parts.push(source.slice(last, match.index))
        const token = match[0]
        if (token.startsWith('**')) {
          parts.push(h('strong', { key: `${keyPrefix}-b${index}` }, token.slice(2, -2)))
        } else if (token.startsWith('`')) {
          parts.push(h('code', { key: `${keyPrefix}-c${index}`, style: styles.mdInlineCode }, token.slice(1, -1)))
        } else {
          const parsed = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
          parts.push(
            h(
              'span',
              { key: `${keyPrefix}-a${index}`, style: styles.mdLink, title: parsed === null ? undefined : parsed[2] },
              parsed === null ? token : parsed[1],
            ),
          )
        }
        last = match.index + token.length
        index += 1
      }
      if (last < source.length) parts.push(source.slice(last))
      return parts.length === 0 ? [''] : parts
    }

    /**
     * 够用的 Markdown 子集：标题、表格、列表、围栏代码块、粗体、行内代码、链接。
     * agy 的回复常见表格，按纯文本显示会挤成一团。
     */
    function renderMarkdown(source) {
      const lines = String(source ?? '').split(/\r?\n/)
      const out = []
      let i = 0
      let key = 0

      while (i < lines.length) {
        const trimmed = lines[i].trim()
        if (trimmed === '') {
          i += 1
          continue
        }

        if (trimmed.startsWith('```')) {
          const body = []
          i += 1
          while (i < lines.length && !lines[i].trim().startsWith('```')) {
            body.push(lines[i])
            i += 1
          }
          i += 1
          out.push(h('pre', { key: `code${key++}`, style: styles.mdCode }, body.join('\n')))
          continue
        }

        if (
          trimmed.startsWith('|') &&
          i + 1 < lines.length &&
          /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) &&
          lines[i + 1].includes('-')
        ) {
          const header = splitTableRow(trimmed)
          i += 2
          const rows = []
          while (i < lines.length && lines[i].trim().startsWith('|')) {
            rows.push(splitTableRow(lines[i]))
            i += 1
          }
          out.push(
            h(
              'table',
              { key: `tbl${key++}`, style: styles.mdTable },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  header.map((cell, column) =>
                    h('th', { key: column, style: styles.mdTh }, renderInline(cell, `th${column}`)),
                  ),
                ),
              ),
              h(
                'tbody',
                null,
                rows.map((cells, row) =>
                  h(
                    'tr',
                    { key: row },
                    cells.map((cell, column) =>
                      h('td', { key: column, style: styles.mdTd }, renderInline(cell, `td${row}-${column}`)),
                    ),
                  ),
                ),
              ),
            ),
          )
          continue
        }

        const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed)
        if (heading !== null) {
          out.push(h('div', { key: `h${key++}`, style: styles.mdHeading }, renderInline(heading[2], 'h')))
          i += 1
          continue
        }

        if (/^[-*+]\s+/.test(trimmed)) {
          const items = []
          while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
            items.push(lines[i].trim().replace(/^[-*+]\s+/, ''))
            i += 1
          }
          out.push(
            h(
              'ul',
              { key: `ul${key++}`, style: styles.mdList },
              items.map((item, index) => h('li', { key: index }, renderInline(item, `li${index}`))),
            ),
          )
          continue
        }

        if (/^\d+[.)]\s+/.test(trimmed)) {
          const items = []
          while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
            items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''))
            i += 1
          }
          out.push(
            h(
              'ol',
              { key: `ol${key++}`, style: styles.mdList },
              items.map((item, index) => h('li', { key: index }, renderInline(item, `oi${index}`))),
            ),
          )
          continue
        }

        const paragraph = []
        while (i < lines.length) {
          const current = lines[i].trim()
          if (
            current === '' ||
            current.startsWith('```') ||
            current.startsWith('|') ||
            /^#{1,6}\s+/.test(current) ||
            /^[-*+]\s+/.test(current) ||
            /^\d+[.)]\s+/.test(current)
          ) {
            break
          }
          paragraph.push(current)
          i += 1
        }
        out.push(h('div', { key: `p${key++}`, style: styles.mdP }, renderInline(paragraph.join(' '), `p${key}`)))
      }
      return out
    }

    function AntigravityToolRow(props) {
      const phase = props && props.phase
      const block = props && props.block
      const callId = block && typeof block.callId === 'string' ? block.callId : ''
      const sid = sessionIdOf(props)
      const [liveLines, setLiveLines] = React.useState([])
      const [stopping, setStopping] = React.useState(false)
      const [killing, setKilling] = React.useState(false)
      const [stopError, setStopError] = React.useState('')
      const [showLog, setShowLog] = React.useState(false)
      const [showResult, setShowResult] = React.useState(true)
      const [collapsed, setCollapsed] = React.useState(false)
      const [elapsed, setElapsed] = React.useState(0)
      const startedAtRef = React.useRef(0)
      const liveLinesRef = React.useRef([])
      const offsetRef = React.useRef(-1)
      const scrollRef = React.useRef(null)
      const stickRef = React.useRef(true)
      const [liveEngine, setLiveEngine] = React.useState('')

      // 运行中每秒刷新耗时；结束时停在最后一次 tick，完成态再用日志里的 [退出] 用时校准。
      // 基准优先取日志里的 [启动] 时刻：卡片被重建时实例上的 ref 会归零，靠它把计时接上。
      React.useEffect(() => {
        if (phase !== 'start') return undefined
        const tick = () => {
          const anchor = startMsFromLines(liveLinesRef.current)
          if (anchor === null && startedAtRef.current === 0) startedAtRef.current = Date.now()
          const base = anchor === null ? startedAtRef.current : anchor
          setElapsed(Math.max(0, Math.floor((Date.now() - base) / 1000)))
        }
        tick()
        const timer = setInterval(tick, 1000)
        return () => clearInterval(timer)
      }, [phase])

      React.useEffect(() => {
        liveLinesRef.current = liveLines
      }, [liveLines])

      // 运行中时结果 metadata 还没生成，block.meta.engine 不存在；按 callId 从运行表取当前引擎。
      React.useEffect(() => {
        if (phase !== 'start' || callId === '') return undefined
        let cancelled = false
        let timer = null
        const poll = async () => {
          try {
            const query = sid !== '' ? `?sid=${encodeURIComponent(sid)}` : ''
            const response = await fetch(`${RUNS_URL}${query}`, { headers: { accept: 'application/json' } })
            const value = await response.json()
            const list = value && value.ok === true && Array.isArray(value.runs) ? value.runs : []
            const hit = list.find((run) => run && run.callId === callId)
            if (hit && typeof hit.engine === 'string' && ENGINE_TITLES[hit.engine]) {
              if (!cancelled) setLiveEngine(hit.engine)
              return
            }
          } catch {
            /* 下一轮再试 */
          }
          if (!cancelled) timer = setTimeout(() => void poll(), LIVE_POLL_MS)
        }
        void poll()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
        }
      }, [phase, callId, sid])

      // 从运行中切到完成时通知输入框控件刷新累计用量；历史卡片重建不会触发。
      const previousPhaseRef = React.useRef(phase)
      React.useEffect(() => {
        const previous = previousPhaseRef.current
        previousPhaseRef.current = phase
        if (previous !== 'start' || phase !== 'result') return undefined
        const timer = setTimeout(() => {
          runBus.dispatchEvent(new Event(RUN_FINISHED))
        }, 400)
        return () => clearTimeout(timer)
      }, [phase])

      // 只在运行中拉实时输出。转后台模式下工具立刻返回、卡片很快进入 result，
      // 这里连第一轮都等不到，因此转后台模式天然不显示过程。
      const pull = React.useCallback(async () => {
        const offset = offsetRef.current
        const firstLoad = offset < 0
        const params = new URLSearchParams()
        params.set('limit', String(firstLoad ? LIVE_INITIAL_ROWS : LIVE_MAX_ROWS))
        if (!firstLoad) params.set('offset', String(offset))
        if (sid !== '') params.set('sid', sid)
        if (callId !== '') params.set('callId', callId)
        const query = `?${params.toString()}`
        try {
          const response = await fetch(`${EVENTS_URL}${query}`, { headers: { accept: 'application/json' } })
          const value = await response.json()
          if (value === null || typeof value !== 'object' || value.ok !== true) return
          if (typeof value.offset === 'number') offsetRef.current = value.offset
          const incoming = Array.isArray(value.events) ? value.events : []
          if (firstLoad) {
            // 只留本次运行：从最后一条 [启动] 起，避免混进上一轮的内容。
            let marker = -1
            for (let i = incoming.length - 1; i >= 0; i -= 1) {
              if (incoming[i].includes(' [启动] ')) {
                marker = i
                break
              }
            }
            if (marker >= 0) setLiveLines(incoming.slice(marker))
            return
          }
          if (incoming.length === 0) return
          setLiveLines((prev) => {
            const base = value.reset === true ? [] : prev
            const next = base.concat(incoming)
            return next.length > LIVE_MAX_ROWS ? next.slice(-LIVE_MAX_ROWS) : next
          })
        } catch {
          // 拉不到就等下一轮，卡片本身的运行状态不受影响。
        }
      }, [callId, sid])

      React.useEffect(() => {
        if (phase !== 'start') return undefined
        let timer = null
        const tick = () => {
          void pull()
          timer = setTimeout(tick, LIVE_POLL_MS)
        }
        timer = setTimeout(tick, LIVE_START_DELAY_MS)
        return () => {
          if (timer !== null) clearTimeout(timer)
        }
      }, [phase, pull])

      // 结束后补拉一次，把最后那条用量行也收进来，统计才准。
      React.useEffect(() => {
        if (phase !== 'result') return undefined
        let cancelled = false
        const timer = setTimeout(() => {
          if (!cancelled) void pull()
        }, 300)
        return () => {
          cancelled = true
          clearTimeout(timer)
        }
      }, [phase, pull])

      // 贴底时才自动跟随；用户往上翻历史就别抢滚动位置。
      React.useEffect(() => {
        const element = scrollRef.current
        if (element === null) return
        if (stickRef.current) element.scrollTop = element.scrollHeight
      }, [liveLines])

      const onScroll = React.useCallback(() => {
        const element = scrollRef.current
        if (element === null) return
        stickRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24
      }, [])

      const stopRun = React.useCallback(async () => {
        if (stopping || killing) return
        setStopping(true)
        setStopError('')
        try {
          if (callId !== '') {
            // 按本次工具调用的 callId 精准终止，避免多会话或多任务并发时误杀。
            const response = await fetch(RUNS_URL, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ action: 'kill', callId, sid }),
            })
            const value = await response.json()
            if (value && value.ok === true && value.requested === true) {
              setKilling(true)
              setStopping(false)
              return
            }
            setStopping(false)
            setStopError('没有进行中的运行')
            return
          }
          if (sid === '') {
            setStopping(false)
            setStopError('请从输入框面板终止')
            return
          }
          const listed = await fetch(`${RUNS_URL}?sid=${encodeURIComponent(sid)}`, {
            headers: { accept: 'application/json' },
          }).then((response) => response.json())
          const runs = listed && listed.ok === true && Array.isArray(listed.runs) ? listed.runs : []
          if (runs.length === 0) {
            setStopping(false)
            setStopError('没有进行中的运行')
            return
          }
          if (runs.length > 1) {
            setStopping(false)
            setStopError('本会话有多个运行，请从输入框面板选择终止')
            return
          }
          await fetch(RUNS_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'kill', id: runs[0].id, sid }),
          })
          setKilling(true)
          setStopping(false)
        } catch {
          setStopping(false)
          setStopError('终止失败')
        }
      }, [callId, killing, sid, stopping])

      const meta = block && typeof block === 'object' && block.meta && typeof block.meta === 'object' ? block.meta : null
      const metaKind = meta && typeof meta.kind === 'string' ? meta.kind : ''
      const metaEngineFromMeta = meta && typeof meta.engine === 'string' && ENGINE_TITLES[meta.engine] ? meta.engine : ''
      const metaEngineFromLive = liveEngine !== '' && ENGINE_TITLES[liveEngine] ? liveEngine : ''
      const metaEngineKnown = metaEngineFromMeta !== '' || metaEngineFromLive !== ''
      const metaEngine = metaEngineFromMeta || metaEngineFromLive || 'antigravity'
      const metaEngineTitle = ENGINE_TITLES[metaEngine] || 'Antigravity'
      const metaEngineShort = metaEngine === 'codex' ? 'codex' : metaEngine === 'claude' ? 'claude' : 'agy'
      const titleSubject = metaEngineKnown ? `${metaEngineTitle} 子代理` : '外部子代理'

      let state = 'preparing'
      let title = titleSubject
      let output = null
      if (phase === 'start') {
        state = 'running'
        title = `${titleSubject} · 运行中`
      } else if (phase === 'result') {
        const failed = (block && (block.isError === true || block.error !== undefined)) || metaKind === 'error'
        if (failed) {
          state = 'error'
          title = `${titleSubject} · 失败`
        } else if (metaKind === 'handoff') {
          state = 'handoff'
          title = `${titleSubject} · 已交回主会话（未完成）`
        } else if (metaKind === 'cancelled') {
          state = 'cancelled'
          title = `${titleSubject} · 已取消`
        } else {
          state = 'ok'
          title = `${titleSubject} · 完成`
        }
        output = resultTextOf(block)
      }
      const dotColor =
        state === 'running'
          ? tokens.success
          : state === 'error'
            ? tokens.danger
            : state === 'handoff'
              ? tokens.warn
              : tokens.faint

      const rows = liveLines.map((line, index) => {
        const parsed = splitLiveLine(line)
        // 用量是 agy 自己上报的 token 用量，标清楚免得和 DSH 上下文混淆。
        const tagText = parsed.tag === '用量' ? `${metaEngineShort}用量` : parsed.tag
        const text =
          parsed.text.length > LIVE_ROW_CHARS ? `${parsed.text.slice(0, LIVE_ROW_CHARS)}…` : parsed.text
        return h(
          'div',
          { key: `${index}:${line}`, style: styles.liveRow },
          parsed.tag === ''
            ? null
            : h(
                'span',
                { style: { ...styles.liveTag, color: LIVE_TAG_COLOR[parsed.tag] ?? tokens.sub } },
                tagText,
              ),
          h(
            'span',
            { style: styles.liveText },
            parsed.time === '' ? null : h('span', { style: styles.liveTime }, parsed.time),
            text,
          ),
        )
      })

      const logScroll =
        rows.length === 0
          ? null
          : h(
              'div',
              {
                ref: scrollRef,
                onScroll,
                onWheel: (event) => event.stopPropagation(),
                className: LIVE_SCROLL_CLASS,
                style: styles.liveScroll,
                'aria-label': `${metaEngineTitle} 实时输出（不进上下文）`,
              },
              ...rows,
            )

      const latestLine = liveLines.length > 0 ? liveLines[liveLines.length - 1] : ''
      const latestParsed = latestLine === '' ? null : splitLiveLine(latestLine)

      // 本次运行的统计：只数真实动作，agy 内部的 update_steps 不算。
      let toolCalls = 0
      let usedTokens = 0
      let durationSeconds = elapsed
      for (const line of liveLines) {
        if (line.includes(' [工具] ') && !line.includes('[工具] update_steps')) toolCalls += 1
        const usage = /\[用量\] (\d+)\s*\//.exec(line)
        if (usage !== null) usedTokens = Number(usage[1])
        const ended = /\[退出\].*用时 (\d+)s/.exec(line)
        if (ended !== null) durationSeconds = Number(ended[1])
      }

      // 结果 metadata 里存着宿主统计好的值，刷新或重建后卡片仍能显示。
      const metaStats =
        block && typeof block === 'object' && block.meta && typeof block.meta === 'object' && block.meta.stats
          ? block.meta.stats
          : null
      if (metaStats !== null) {
        toolCalls = Number(metaStats.toolCalls) || toolCalls
        usedTokens = Number(metaStats.tokens) || usedTokens
        durationSeconds = Number(metaStats.seconds) || durationSeconds
      }
      const logLineCount =
        liveLines.length > 0 ? liveLines.length : metaStats !== null ? Number(metaStats.lines) || 0 : 0

      const statsVisible = state !== 'running' && (toolCalls > 0 || usedTokens > 0)

      const runningLog = state === 'running' && !collapsed ? logScroll : null

      // 过程与结果都做成缩进行：箭头表示状态，整行可点，不写「展开」「收起」。
      const sectionRow = (label, expanded, toggle) =>
        h(
          'div',
          {
            className: 'agy-row',
            role: 'button',
            tabIndex: 0,
            'aria-expanded': expanded,
            style: styles.sectionRow,
            onClick: toggle,
            onKeyDown: (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                toggle()
              }
            },
          },
          h('span', { style: styles.rowChevron }, expanded ? '▾' : '▸'),
          h('span', null, label),
        )

      const finishedLog =
        state !== 'running' && (rows.length > 0 || logLineCount > 0)
          ? h(
              'div',
              null,
              sectionRow('过程', showLog, () => setShowLog((value) => !value)),
              showLog
                ? logScroll !== null
                  ? h('div', { style: styles.logBody }, logScroll)
                  : h(
                      'div',
                      { style: { ...styles.logBody, color: tokens.faint, fontSize: 11 } },
                      '本次日志没有加载到当前页面，可以直接看 antigravity-live.log。',
                    )
                : null,
            )
          : null

      const resultLabel =
        state === 'error'
          ? '失败'
          : state === 'handoff'
            ? '已交回主会话'
            : state === 'cancelled'
              ? '已取消'
              : '结果'
      const resultBorderColor =
        state === 'error'
          ? tokens.danger
          : state === 'handoff'
            ? tokens.warn
            : state === 'cancelled'
              ? tokens.line
              : tokens.accent

      const resultBox =
        state !== 'running' && output !== null
          ? h(
              'div',
              null,
              sectionRow(resultLabel, showResult, () => setShowResult((value) => !value)),
              showResult
                ? h(
                    'div',
                    {
                      style: { ...styles.resultBody, borderLeftColor: resultBorderColor },
                    },
                    ...renderMarkdown(output),
                  )
                : null,
            )
          : null

      return h(
        'div',
        {
          style: { display: 'flex', flexDirection: 'column', gap: 4, padding: '4px 0' },
          'data-tool': 'ext_subagent',
          'data-state': state,
        },
        h('style', { key: 'agy-live-css' }, LIVE_SCROLL_STYLE),
        h(
          'div',
          {
            style: { ...styles.toolHead, cursor: state === 'running' ? 'pointer' : 'default' },
            role: state === 'running' ? 'button' : undefined,
            tabIndex: state === 'running' ? 0 : undefined,
            'aria-expanded': state === 'running' ? !collapsed : undefined,
            title: state === 'running' ? (collapsed ? '展开执行过程' : '收起执行过程') : undefined,
            onClick: state === 'running' ? () => setCollapsed((value) => !value) : undefined,
            onKeyDown:
              state === 'running'
                ? (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setCollapsed((value) => !value)
                    }
                  }
                : undefined,
          },
          h('span', { style: { width: 6, height: 6, borderRadius: 3, background: dotColor, flex: 'none' } }),
          h('span', { style: { flex: 'none' } }, title),
          state === 'running'
            ? h(
                'span',
                { style: { color: tokens.faint, flex: 'none' } },
                elapsed > 0 ? `· ${elapsed}s` : '···',
              )
            : null,
          state === 'running' && collapsed && latestParsed !== null
            ? h(
                'span',
                { style: styles.latest },
                h(
                  'span',
                  { style: { color: LIVE_TAG_COLOR[latestParsed.tag] ?? tokens.sub, flex: 'none' } },
                  latestParsed.tag === '用量' ? `${metaEngineShort}用量` : latestParsed.tag,
                ),
                h('span', { style: styles.latestText }, latestParsed.text),
              )
            : h('span', { style: { flex: 1 } }),
          state === 'running' ? h('span', { style: styles.chevron }, collapsed ? '▸' : '▾') : null,
          statsVisible
            ? h(
                'span',
                {
                  className: 'agy-stat',
                  style: styles.statBadge,
                  title: `本次运行：${metaEngineTitle} 自己上报的工具调用次数与 token 用量`,
                },
                h('span', null, `${toolCalls} 次工具调用`),
                h('span', { style: { opacity: 0.5 } }, '·'),
                h('span', null, `${metaEngineShort} ${formatTokens(usedTokens)} token`),
                h('span', { style: { opacity: 0.5 } }, '·'),
                h('span', null, `${logLineCount} 行`),
                h('span', { style: { opacity: 0.5 } }, '·'),
                h('span', null, `${durationSeconds}s`),
              )
            : null,
          state === 'running'
            ? h(
                'button',
                {
                  type: 'button',
                  style: styles.stopBtn,
                  onClick: (event) => {
                    event.stopPropagation()
                    void stopRun()
                  },
                  disabled: stopping || killing,
                  title: `终止这个 ${metaEngineTitle} 子进程`,
                },
                stopping ? '终止中…' : killing ? '已请求终止' : '终止',
              )
            : null,
          stopError === ''
            ? null
            : h('span', { style: { color: tokens.danger, fontSize: 10.5, flex: 'none' } }, stopError),
        ),
        runningLog,
        finishedLog,
        resultBox,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        installAgyStatusTitlePolish()
        ctx.slots.inject('conversation.input.left', () =>
          ctx.slots.register(
            { name: 'conversation.input.left', id: 'multi-subagent', order: 20 },
            Control,
          ),
        )
        ctx.slots.inject('tool.call.toolview', () =>
          ctx.slots.register({ name: 'tool.call.toolview', key: 'ext_subagent' }, AntigravityToolRow),
        )
        // 历史会话里的旧工具名卡片仍用同一组件渲染。
        ctx.slots.inject('tool.call.toolview', () =>
          ctx.slots.register({ name: 'tool.call.toolview', key: 'antigravity' }, AntigravityToolRow),
        )
      },
    }
  },
})
