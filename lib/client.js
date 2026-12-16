/**
 * 输入框工具行左侧的 Antigravity 控件。
 *
 * 设置：
 *   启用     关掉后 antigravity 工具退出本会话的模型上下文；误调由 guard 拦下并交回主会话接手
 *   权限     reject / allow，决定 shim 如何应答 agy 的 session/request_permission
 *   模型     基础模型（Gemini 4 Neon / Carbon / Hydrogen、Orchestrator、Claude…）
 *   思考强度 该基础模型自带的强度变体（低/中/高/极高）
 *   调用倾向 四档预设 + 自定义，决定开关打开时注入给主模型的调用规则提示词
 *
 * 模型与强度在 agy 里本来就是同一个维度：`gemini-4-neon-high` 这类 id 已经带强度。
 * 所以界面上拆成两个下拉，底层只发一个真实存在的 model id，避免 `--effort` 与
 * 模型后缀互相打架。
 *
 * 数据面：GET/POST /api/dsh-antigravity-subagent/state（宿主半边提供）。
 */

window.__ModuleLoader__.load({
  id: 'dsh-antigravity-subagent',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const STATE_URL = '/api/dsh-antigravity-subagent/state'
    const RUNS_URL = '/api/dsh-antigravity-subagent/runs'
    const EVENTS_URL = '/api/dsh-antigravity-subagent/events'
    const QUOTA_URL = '/api/dsh-antigravity-subagent/quota'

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
    const EFFORT_LABEL = { low: '低 (low)', medium: '中 (medium)', high: '高 (high)', xhigh: '极高 (xhigh)', max: '最高 (max)' }
    const SUFFIX_RE = /^(.*)-(xhigh|high|medium|low)$/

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
      const [quota, setQuota] = React.useState(null)
      const [quotaLoading, setQuotaLoading] = React.useState(false)
      const [promptDraft, setPromptDraft] = React.useState('')
      const [promptDirty, setPromptDirty] = React.useState(false)
      const [pendingCustom, setPendingCustom] = React.useState(false)
      const [savingPrompt, setSavingPrompt] = React.useState(false)
      const triggerRef = React.useRef(null)
      const flashTimerRef = React.useRef(null)
      const quotaTimerRef = React.useRef(null)
      const promptDirtyRef = React.useRef(false)

      const effective = state ? state.session || state.global : null
      const usage = state && state.usage && typeof state.usage === 'object' ? state.usage : null
      promptDirtyRef.current = promptDirty || pendingCustom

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
            if (value && value.ok === true) setQuota(value)
          } catch {
            /* 额度读失败只影响显示，不影响设置 */
          } finally {
            setQuotaLoading(false)
          }
        },
        [sid],
      )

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
          const target = event.target
          if (triggerRef.current && triggerRef.current.contains(target)) return
          if (target && target.closest && target.closest('[data-antigravity-panel]')) return
          setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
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
              body: JSON.stringify({ action: 'kill', id }),
            })
          } catch {
            /* ignore */
          }
          loadRuns()
        },
        [loadRuns],
      )

      const toggle = () => {
        const rect = triggerRef.current ? triggerRef.current.getBoundingClientRect() : null
        if (rect) {
          setAnchor({
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 308)),
            bottom: window.innerHeight - rect.top + 6,
          })
        }
        setOpen((value) => !value)
        if (!open) {
          load()
          // 点开设置：按 10 分钟缓存取额度。10 分钟内（含运行前后刚查过的）直接用缓存，过期才查 agy。
          void loadQuota({ maxAgeMs: 10 * 60 * 1000 })
        }
      }

      const enabled = effective ? effective.enabled === true : false
      // 状态点：插件关闭 → 灰；额度未知/查询失败 → 灰；其余按周/5h 剩余比例分级。
      const dotState =
        enabled !== true ? 'gray' : quota && typeof quota.level === 'string' && quota.level !== 'unknown' ? quota.level : 'gray'
      const currentQuotaGroup = quota && quota.group && quota.quota ? quota.quota[quota.group] : null
      const fiveHourUsedPct = usedPercentOf(currentQuotaGroup?.fiveHour)
      const permission = effective ? effective.permission || 'allow' : 'allow'
      const model = effective ? effective.model || 'follow' : 'follow'
      const models = state && state.global && Array.isArray(state.global.models) ? state.global.models : []
      const groups = groupModels(models)
      const promptPresets = state && Array.isArray(state.promptPresets) ? state.promptPresets : []
      const maxPromptLength =
        state && Number.isFinite(state.maxCustomPromptLength) && state.maxCustomPromptLength > 0
          ? state.maxCustomPromptLength
          : 2000
      const savedCustomPrompt = effective && typeof effective.customPrompt === 'string' ? effective.customPrompt : ''
      const savedCustomClean = savedCustomPrompt.replace(/\r\n?/g, '\n').replace(/\0/g, '').trim()
      const serverPromptPreset = effective && typeof effective.promptPreset === 'string' ? effective.promptPreset : 'balanced'
      const shownPromptPreset = pendingCustom ? 'custom' : serverPromptPreset
      const activePromptPreset = promptPresets.find((preset) => preset.id === shownPromptPreset) || null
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

      const selectPromptPreset = (id) => {
        if (id === shownPromptPreset) return
        setError('')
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
      }, [sid])

      const icon = h('img', {
        src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAAEnQAABJ0Ad5mH3gAAAb5SURBVFhH3Zj7c5TVGcdtnbbamV7+gLbTmf5SfuhFpiBLYglVI0wFEqGIWi1KRQqGNvXS0oKlbe7JZpMACZltSDBiqCJRZAIxQRRGhRBRCkGRgCUSyCbmvtnbu+f9dJ5331c3L3uD0B/ab+aZTbLnPOdznnPOcy433PD/IuAL19Ps/q9ZwBfNzysamYpZPu3tpSybo68CM4H7gd8DfwEKgGKgFCiLYyVmmXxgPfA4cA9wC3CT2YYRgKuWVAS+ATyplOoC/EAI0EwLX6VZ9UJKKZ9SqgNYBHwZuNHefkIBXwJmA4dMp7ppRmNqCjJ9WP68gAv4VkqQVsiBNOBfSilxIk7lM4l00KMssSxA8S3WAkxLOidNwG8qpd6IcpJEOroBZAM0zF52sqSeGVVdKbUP+HpcyKjV+oQ5rFIxqaQRXWmE+joIvl1FaJ8LdeIQBHxgtJ2SrDn66+jFeYWAm4ETZqUk/TfoUOEJhj9wcrlpGoPl32Ps6Wn4Vs5A21YKE95UIa1CMtRfuQIwKj/NAIIpwRlDq9H7yXO813orp1+cxXn3bVwumMvw7+bivXcWIbcL/P5U5qRICp0HvntF6okCvM9MA0m7LUM7PHGe/R3L2fva3RzYncWR+sV0ORdzYV0WA6vuZmzpnWj7X7Uq2F1MktnmJcCRCDBX5kIywMiigCMXmtjyxgPU7n+U7btX81JjDgc2P87xv63kXO5D9D2UzejqFaihoaSA5hwcAO6SlDNpmKMAZYdICKibox8M+9l87E+sb/stz+zdQN6ufCoaS3i2tpiW4r/Sse4pzuSs5uLSJfhffz2V9COAg0BWIkDZkoxEbK9tyYremcHTrG3P5TctBTzWvJmcnQ08/ezzFNbuoM5Zx56NFbz15N85+XAOnsoadF2lAjgELE4EKPtmUkCxhlO7WLYnj3t317OkqZlljW0s33aInK2H2ehqpzq/mRfWN9CeW8H7fywn4Bn8rHNxJIDDwC8SAcrGHxfQcv+pb5RVbW4W7NrO/B37uKv+Hea7T7Fo60cs23yWxypOs67kXcryDtKwYQ97ntpO3/vnUgVcmghQTiAJACM/B3vOkvlCI5nPtZFR10nG1rNkbOnl9k0DzK/8lCUuD4+U9fBE8Yfk53dSveEA7732IWFNJYIUwJEpAkZU1tGJo76FOXXvkl59jrQqD2kVI/zU5WWuy8c85wTZZSP8qsTD2uILbMzvornpIybGg0S295i6DoC6zmggyIOvvIPDfYy0mm4cVf04XONML/bzgzyNH+Zp3FoYIrMsQFapl1+WDpNTeokKdw99nsB/N4JK1znSO0xGw3Fm13Qzq7Kfmc5x0suDrGgMU9SqKG/Xydmpk+lS3FGqsbAswAPOcXKrBjnZLYBxF/PUAMVnWOlsOdrHjGqJnMeAu8cdZO9JhTfwearzh+Ctbp1HGnTmFIdZVB7ivnIfTW8GCYR04ozyFAF1HY9XY+XLl5hZ1YfDNcZsZ5DmE8oAkkalXcNM0FO9kF2tM7dEsaBc4w/PhxgalzRl924oJUC5Q8QEFIAjPX7m1XlwVI7yoyI/a18MMxGMPWRSXqzlpI6jUCfTqciuDHO0OwIYo05KeTBmohZnmtLZ1jlO+qYhHOU+flwYovNC3MYMWZBrmiC9SOdnxYrSFkVYRf5vU0qAMbc6+WvAG2bVSyOkV45zS1GQgtZIkXhwIgMe6PgYbnfBHBnqSsUHlyKVbHVT2ur+bD8sWD19+ZSfO2vGcDgDrPlnmAGvGb2oFmJJ6ss0KN4P6SWQVqSTu1Mx4osJKIeFhYkA10QDWhP+TL/GgzvGyKjyc3+9RtflyEpMBmdJfHT3w/IGmFUEt5Xq/OOwjhZ1flBKybG/H7gjEWC2/cDaMxwm9xUvP6/1s9itcbg7MocSDa1dUlTqHPs3zN8EMwthwRadQ2c/X/Hmsb8X+EmiA+t0ICDlhSGg6RS0+chy+1lUG6K1a3Kvr0ZSR6J+4hNYWA3T83VW7dC5OByBN/shR/5vT4qeDVKeI962AH0hne1HNcrawxzvSbxiU5E1LQa8sOkg1LwZ+V2pzy5Nu8yXhtiA5qecaMesm5aVKqYKZ8ma11ZEJRDmlWTUnH/GaNr5DJlfyrVPniOkkmy/Ka3Wq5EBGUlfcmGXQIg9Ezd60TJXkLyVyB3VmN9WNK+zLL9iskHEf1Wwy4T8PtBq5iej02YqkL+v2UwfVhDHzcgJXPLHo2iZw/01YIVSSkA/Bi6bV0NJqJL1ZWsSk00+llnfS1mpI3nuoqxWpVSzOedkWK/5jdBKP+JEbvzyJDfPfNeTLUn2TTl9xDP5XkzKyg4hQPJ68R1rvqU8rPEUBSnPcmIy/FMx8WH5nBpcLEU7vxaz+/uf138AdbPasdalHjQAAAAASUVORK5CYII=',
        width: 14,
        height: 14,
        alt: '',
        'aria-hidden': true,
        style: { borderRadius: 3, flex: 'none', display: 'block' },
      })

      const row = (label, control) => h('div', { style: styles.row }, h('span', { style: styles.label }, label), control)

      const effortDisabled = currentGroup === undefined || currentGroup.efforts.length === 0

      const panel = open
        ? h(
            'div',
            {
              'data-antigravity-panel': 'true',
              role: 'dialog',
              'aria-label': 'Antigravity 子代理设置',
              style: anchor
                ? { ...styles.panel, left: anchor.left, bottom: anchor.bottom }
                : { ...styles.panel, left: 8, bottom: 120 },
            },
            h(
              'div',
              { style: styles.panelHead },
              h('span', { style: styles.panelTitle }, 'Antigravity 子代理'),
              h(
                'button',
                { type: 'button', style: styles.closeBtn, 'aria-label': '关闭', onClick: () => setOpen(false) },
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
                  'aria-label': '启用 Antigravity 子代理',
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
              '权限',
              h(
                'select',
                {
                  style: styles.control,
                  value: permission,
                  onChange: (event) => save({ permission: event.target.value }),
                },
                h('option', { value: 'reject' }, '拒绝工具请求 (reject)'),
                h('option', { value: 'allow' }, '允许工具请求 (allow)'),
              ),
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
              '放行后 agy 可以在无确认的情况下执行命令与写文件。',
            ),
            row(
              '模型',
              h(
                'select',
                {
                  style: styles.control,
                  value: model === 'follow' ? 'follow' : currentBase,
                  onChange: (event) => chooseBase(event.target.value),
                },
                h('option', { value: 'follow' }, '跟随 agy 当前选择'),
                groups.map((group) => h('option', { key: group.base, value: group.base }, group.label)),
              ),
            ),
            row(
              '思考强度',
              h(
                'select',
                {
                  style: effortDisabled ? { ...styles.control, opacity: 0.55 } : styles.control,
                  value: currentEffort ?? '',
                  disabled: effortDisabled,
                  onChange: (event) => {
                    if (currentGroup === undefined) return
                    save({ model: `${currentGroup.base}-${event.target.value}` })
                  },
                },
                effortDisabled
                  ? h('option', { value: '' }, model === 'follow' ? '跟随 agy 当前选择' : '该模型无强度变体')
                  : [
                      currentEffort === null ? h('option', { key: '__none', value: '' }, '（未指定）') : null,
                      ...currentGroup.efforts.map((item) =>
                        h('option', { key: item.value, value: item.value }, EFFORT_LABEL[item.value] ?? item.value),
                      ),
                    ],
              ),
            ),
            row(
              '调用倾向',
              h(
                'select',
                {
                  style: styles.control,
                  value: promptPresets.length === 0 ? '' : shownPromptPreset,
                  'aria-label': 'agy 调用倾向',
                  onChange: (event) => selectPromptPreset(event.target.value),
                },
                promptPresets.length === 0
                  ? h('option', { value: '' }, '加载中…')
                  : promptPresets.map((preset) => h('option', { key: preset.id, value: preset.id }, preset.label)),
              ),
            ),
            activePromptPreset && activePromptPreset.description
              ? h(
                  'div',
                  { style: { ...styles.hint, marginTop: -4, paddingLeft: 74 } },
                  activePromptPreset.description,
                )
              : null,
            shownPromptPreset === 'custom'
              ? h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 } },
                  h('textarea', {
                    value: promptDraft,
                    rows: 6,
                    spellCheck: false,
                    'aria-label': '自定义调用提示词',
                    placeholder: '写清主模型什么时候应该调用 agy、怎么分工（Ctrl+Enter 保存）',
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
                    { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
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
                          style: { ...styles.refreshBtn, height: 22, padding: '0 8px', fontSize: 10.5 },
                          onClick: fillDefaultPrompt,
                        },
                        '填入默认',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          disabled: !canSavePrompt,
                          style: {
                            ...styles.refreshBtn,
                            height: 22,
                            padding: '0 10px',
                            fontSize: 10.5,
                            ...(canSavePrompt
                              ? { borderColor: tokens.accent, color: tokens.accent }
                              : { opacity: 0.5, cursor: 'default' }),
                          },
                          onClick: () => void saveCustomPrompt(),
                        },
                        savingPrompt ? '保存中…' : '保存',
                      ),
                    ),
                  ),
                  promptEmpty && promptHasUnsaved
                    ? h('span', { style: { ...styles.hint, color: tokens.danger } }, '提示词不能为空。')
                    : promptTooLong
                      ? h('span', { style: { ...styles.hint, color: tokens.danger } }, `超过 ${maxPromptLength} 字上限，请精简后再保存。`)
                      : null,
                )
              : null,
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 } },
              h(
                'div',
                { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
                h('span', { style: styles.label }, '额度'),
                enabled
                  ? h(
                      'button',
                      {
                        type: 'button',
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
                        title: '强制重新查询 agy 额度',
                        onClick: () => void loadQuota({ force: true }),
                      },
                      quotaLoading ? '刷新中…' : '刷新',
                    )
                  : null,
              ),
              enabled !== true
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
                    '插件已关闭，不检查',
                  )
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
                          h('span', { style: { color: tokens.sub, fontSize: 11 } }, '额度未知（agy 查询失败）'),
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
              h('span', { style: styles.footText }, `${groups.length} 个模型 · ${models.length} 个变体`),
              h(
                'button',
                {
                  type: 'button',
                  style: styles.refreshBtn,
                  disabled: refreshing,
                  onClick: async () => {
                    setRefreshing(true)
                    await save({ refreshModels: true })
                    setRefreshing(false)
                  },
                },
                refreshing ? '刷新中…' : '从 agy 刷新',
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
                ? 'Antigravity 子代理：已启用'
                : 'Antigravity 子代理：已关闭（调用会提示未开启并交回主会话）') +
              (currentQuotaGroup !== null
                ? `｜额度 ${quota.group === 'gemini' ? 'Gemini' : 'Claude'} 周剩余 ${formatPercent(currentQuotaGroup.weekly?.remaining)} · 5h 剩余 ${formatPercent(currentQuotaGroup.fiveHour?.remaining)}${fiveHourUsedPct === null ? '' : `（已用 ${fiveHourUsedPct}%）`}`
                : '') +
              (usage !== null && usage.runs > 0
                ? `｜累计 ${usage.runs} 次 · ${formatTokens(usage.tokens)} token`
                : ''),
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            'aria-label': 'Antigravity 子代理',
            onClick: toggle,
            onMouseEnter: () => setHovered(true),
            onMouseLeave: () => setHovered(false),
          },
          icon,
          h('span', {
            title:
              dotState === 'gray'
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
      return { time: match[1], tag: match[2], text: match[3] }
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
        const query = firstLoad ? `?limit=${LIVE_INITIAL_ROWS}` : `?offset=${offset}&limit=${LIVE_MAX_ROWS}`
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
      }, [])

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
              body: JSON.stringify({ action: 'kill', callId }),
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
            body: JSON.stringify({ action: 'kill', id: runs[0].id }),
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

      let state = 'preparing'
      let title = 'Antigravity 子代理'
      let output = null
      if (phase === 'start') {
        state = 'running'
        title = 'Antigravity 子代理 · 运行中'
      } else if (phase === 'result') {
        const failed = (block && (block.isError === true || block.error !== undefined)) || metaKind === 'error'
        if (failed) {
          state = 'error'
          title = 'Antigravity 子代理 · 失败'
        } else if (metaKind === 'handoff') {
          state = 'handoff'
          title = 'Antigravity 子代理 · 已交回主会话（未完成）'
        } else if (metaKind === 'cancelled') {
          state = 'cancelled'
          title = 'Antigravity 子代理 · 已取消'
        } else {
          state = 'ok'
          title = 'Antigravity 子代理 · 完成'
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
        const tagText = parsed.tag === '用量' ? 'agy用量' : parsed.tag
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
                'aria-label': 'Antigravity 实时输出（不进上下文）',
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
          'data-tool': 'antigravity',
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
                  latestParsed.tag === '用量' ? 'agy用量' : latestParsed.tag,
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
                  title: '本次运行：agy 自己上报的工具调用次数与 token 用量',
                },
                h('span', null, `${toolCalls} 次工具调用`),
                h('span', { style: { opacity: 0.5 } }, '·'),
                h('span', null, `agy ${formatTokens(usedTokens)} token`),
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
                  title: '终止这个 Antigravity 子进程',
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
        ctx.slots.inject('conversation.input.left', () =>
          ctx.slots.register(
            { name: 'conversation.input.left', id: 'antigravity-subagent', order: 20 },
            Control,
          ),
        )
        ctx.slots.inject('tool.call.toolview', () =>
          ctx.slots.register({ name: 'tool.call.toolview', key: 'antigravity' }, AntigravityToolRow),
        )
      },
    }
  },
})
