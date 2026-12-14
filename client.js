window.__ModuleLoader__.load({
  id: 'dsh-admin-mode',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const slot = 'sidebar.session.action'
    const namespace = 'local-admin-mode'
    const target = { sessionId: 'session-dsh-admin-mode', agentPreset: 'admin' }
    const switchWorkspace = { sessionId: target.sessionId, agentPreset: 'admin-switch-workspace' }
    const workspaceSlot = 'conversation.input.dock'
    const css = `
      .dsh-admin-mode { display: flex; flex: 1 1 auto; flex-direction: column; gap: 6px; min-width: 0; }
      .dsh-admin-mode-native { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .dsh-admin-mode-button {
        display: flex; align-items: center; justify-content: center; gap: 8px; min-width: 0; min-height: 38px;
        padding: 6px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px;
        background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
        font: inherit; text-align: center; cursor: pointer;
      }
      .dsh-admin-mode-button:hover { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-brand-primary); }
      .dsh-admin-mode-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .dsh-admin-mode-button[aria-busy='true'] { cursor: progress; }
      .dsh-admin-mode-button > svg { color: var(--dsw-alias-brand-primary); flex: none; }
      .dsh-admin-mode-button > strong { font-size: 16px; font-weight: 700; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dsh-admin-mode-error { color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
      .dsh-admin-mode[data-rail='true'] .dsh-admin-mode-button { width: 36px; min-height: 36px; padding: 0; }
      .dsh-admin-mode[data-rail='true'] .dsh-admin-mode-native { align-items: flex-start; flex-direction: column; gap: 4px; }
    `
    const workspaceCss = `
      .dsh-admin-workspace { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; padding: 0 4px 6px; }
      .dsh-admin-workspace button {
        display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; min-height: 28px; padding: 4px 8px;
        border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: transparent;
        font: inherit; font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-primary); cursor: pointer;
      }
      .dsh-admin-workspace button:hover:not([aria-disabled=true]),
      .dsh-admin-workspace button[aria-expanded=true] { background: var(--dsw-alias-interactive-bg-hover); }
      .dsh-admin-workspace button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .dsh-admin-workspace button[aria-disabled=true] { color: var(--dsw-alias-label-secondary); cursor: default; }
      .dsh-admin-workspace svg { flex: none; }
      .dsh-admin-workspace span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dsh-admin-workspace .path { flex: 1; min-width: 0; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
      .dsh-admin-workspace small { width: 100%; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
      .dsh-admin-workspace [role=alert] { width: 100%; font-size: 13px; color: var(--dsw-alias-state-error-primary); }
    `

    function Shield() {
      return h('svg', { width: 19, height: 19, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M12 2.7c2.2 1.5 4.45 2.25 7.4 2.8v5c0 4.35-2.8 7.2-7.4 9.6-4.6-2.4-7.4-5.25-7.4-9.6v-5C7.55 4.95 9.8 4.2 12 2.7Z', stroke: 'currentColor', strokeWidth: 1.7, strokeLinejoin: 'round' }),
        h('path', { d: 'm8.7 11.1 2.05 2.05 4.2-4.2', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    return {
      inject: ['slots', 'locale', 'uiWorkspace', 'sessions', 'layout'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(namespace, {
          en: {
            title: 'Administrator mode', opening: 'Opening administrator mode…',
            failed: 'Could not open administrator mode. Try again.',
            accessDenied: 'You do not have permission to open administrator mode.',
            workspaceRequired: 'Choose Add workspace in the sidebar, then open Administrator mode again.',
            workspace: 'Admin workspace', defaultName: 'Default workspace', switching: 'Switching workspace…',
            blankHint: 'Switch here to stay in Administrator mode. The workspace menu above opens a regular conversation.',
            missingOrigin: 'To send the first message, add the original workspace again in the sidebar, then return here:',
            queued: 'Send or remove queued messages before switching workspaces.',
            change: 'Switch workspace and keep this conversation', busy: 'Wait for the current task to finish before switching.',
            unavailable: 'That workspace is no longer available. Choose another one.',
            switchFailed: 'Could not confirm the change. Check the current workspace and try again.',
          },
          zh: {
            title: '管理员模式', opening: '正在打开管理员模式…',
            failed: '无法打开管理员模式，请重试。',
            accessDenied: '当前身份没有权限打开管理员模式。',
            workspaceRequired: '请先在侧栏点击「添加工作区」，再打开管理员模式。',
            workspace: '管理员工作区', defaultName: '默认工作区', switching: '正在切换工作区…',
            blankHint: '在这里切换目录可保留管理员对话。上方的工作区菜单会打开普通会话。',
            missingOrigin: '发送首条消息前，请先在侧栏重新添加原工作区，再返回管理员模式：',
            queued: '请先处理或移除排队的消息，再切换工作区。',
            change: '切换工作区，保留当前对话', busy: '请等当前任务结束后再切换工作区。',
            unavailable: '该工作区已移除或目录不可用，请选择其他工作区。',
            switchFailed: '未能确认切换结果，请核对当前工作区后重试。',
          },
        }))
        const t = ctx.locale.bind(namespace)
        const subscribe = listener => ctx.locale.subscribe(listener)
        const snapshot = () => ctx.locale.getSnapshot()

        async function requestAdmin(workspaceId) {
          const id = await ctx.sessions.create(workspaceId === undefined ? target : { ...switchWorkspace, workspaceId })
          if (id !== target.sessionId) throw new Error('The reserved administrator session was not returned.')
          return id
        }

        function WorkspacePicker({ session, input, useSessions, useWorkspaces, useProjection, useRemoteAccess, renderFactorySlot, t }) {
          const anchorRef = React.useRef(null)
          const [open, setOpen] = React.useState(false)
          const [pending, setPending] = React.useState(false)
          const [error, setError] = React.useState(null)
          const cwd = useProjection('workingDirectory')
          const remoteHost = useProjection('workingDirectoryHost')
          const selected = useWorkspaces(state => state.items.find(item => item.path === cwd))
          const blank = session.blank && !session.promptAttempted
          const detached = useWorkspaces(state => blank && state.phase === 'ready'
            && !state.items.some(item => item.sessionIds.includes(session.sessionId)))
          const original = useSessions(state => detached ? state.byId[session.sessionId]?.cwd : undefined)
          const sending = input.phase !== 'plain' && input.phase !== 'claimed'
          const queued = input.queue.length > 0
          const busy = sending || queued || session.running || session.pendingSubmissions.length > 0 || session.openState !== 'open'
          const allowed = useRemoteAccess('session/create')
          React.useEffect(() => { if (busy) setOpen(false) }, [busy])
          if (!allowed || remoteHost || !cwd) return null

          async function pick(workspaceId) {
            setOpen(false)
            setError(null)
            if (!anchorRef.current || busy || pending || workspaceId === selected?.workspaceId) return
            setPending(true)
            try {
              await requestAdmin(workspaceId)
            } catch (cause) {
              const code = cause?.rpcError?.code
              setError(code === 'workspace/not-found' ? 'unavailable' : code === 'session/agent-busy' ? 'busy'
                : code === 'admin-mode/input-pending' ? 'queued' : code === 'remote-access/denied' ? 'accessDenied' : 'switchFailed')
            } finally {
              setPending(false)
            }
          }

          const name = selected?.title === 'default-workspace' ? t('defaultName') : selected?.title || cwd.split('/').pop() || cwd
          const label = pending ? t('switching') : `${t('workspace')} · ${name}`
          const hint = queued ? t('queued') : busy ? t('busy') : t('change')
          return h('div', { className: 'dsh-admin-workspace' },
            h('style', null, workspaceCss),
            h('button', {
              type: 'button', ref: anchorRef, title: `${hint}\n${cwd}`, 'aria-disabled': pending || busy,
              'aria-label': `${label}. ${hint}`, 'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-busy': pending,
              onClick: () => {
                if (pending || busy) return
                setError(null)
                setOpen(value => !value)
              },
            },
            h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, 'aria-hidden': true },
              h('path', { d: 'M3 7a2 2 0 0 1 2-2h5l2.5 3H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z', strokeLinejoin: 'round' })),
            h('span', null, label),
            h('svg', { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': true },
              h('path', { d: 'M2 4l4 4 4-4', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }))),
            h('span', { className: 'path', title: cwd, role: 'status' }, cwd),
            blank && h('small', null, original ? `${t('missingOrigin')} ${original}` : t('blankHint')),
            error && h('div', { role: 'alert' }, t(error)),
            renderFactorySlot('workspace.picker', {
              open, anchorRef, selectedId: selected?.workspaceId, onPick: pick, onClose: () => setOpen(false),
            }))
        }

        function AdminEntry({ wide, children }) {
          React.useSyncExternalStore(subscribe, snapshot)
          const mounted = React.useRef(false)
          const pending = React.useRef(false)
          const [busy, setBusy] = React.useState(false)
          const [error, setError] = React.useState(null)
          React.useEffect(() => {
            mounted.current = true
            return () => { mounted.current = false }
          }, [])

          async function open() {
            if (pending.current) return
            pending.current = true
            setBusy(true)
            setError(null)
            const navigation = ctx.layout.beginNavigation()
            try {
              const id = await requestAdmin()
              if (mounted.current && !navigation.aborted) ctx.uiWorkspace.openSession(id)
            } catch (cause) {
              if (mounted.current && !navigation.aborted) {
                console.error('[administrator mode]', cause)
                const code = cause?.rpcError?.code
                setError(code === 'admin-mode/workspace-required' ? 'workspaceRequired'
                  : code === 'remote-access/denied' ? 'accessDenied' : 'failed')
              }
            } finally {
              pending.current = false
              if (mounted.current) setBusy(false)
            }
          }

          const label = t(busy ? 'opening' : 'title')
          return h('div', { className: 'dsh-admin-mode', 'data-rail': String(!wide) },
            h('style', null, css),
            h('button', {
              type: 'button', className: 'dsh-admin-mode-button', onClick: open,
              'aria-label': label, 'aria-busy': busy, 'aria-disabled': busy, title: error && !wide ? t(error) : label,
            }, h(Shield), wide ? h('strong', null, label) : null),
            h('span', {
              role: 'status', className: 'dsh-admin-mode-error',
              style: wide && error ? undefined : { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' },
            }, error ? t(error) : ''),
            h('div', { className: 'dsh-admin-mode-native' }, children))
        }

        ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, id: namespace, order: -100 }, AdminEntry))
        ctx.slots.inject(workspaceSlot, () => ctx.slots.register({
          name: workspaceSlot, id: namespace, order: -100, locale: namespace,
        }, props => props.sessionId === target.sessionId ? h(WorkspacePicker, props) : null))
      },
    }
  },
})
