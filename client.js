window.__ModuleLoader__.load({
  id: 'dsh-admin-mode',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const slot = 'sidebar.session.action'
    const namespace = 'local-admin-mode'
    const target = { sessionId: 'session-dsh-admin-mode', agentPreset: 'admin' }
    const switchWorkspace = { sessionId: target.sessionId, agentPreset: 'admin-switch-workspace' }
    const workspaceSlot = 'plugins.bundle.config'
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
      .dsh-admin-workspace { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 16px; align-items: center; }
      .dsh-admin-workspace h4 { margin: 0; font-size: 14px; font-weight: 500; line-height: 20px; color: var(--dsw-alias-label-primary); }
      .dsh-admin-workspace p { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
      .dsh-admin-workspace > p { grid-column: 1 / -1; }
      .dsh-admin-workspace [role=alert] { color: var(--dsw-alias-state-error-primary); }
      .dsh-admin-workspace button {
        padding: 0 10px; min-height: 28px; border: 0; border-radius: 8px; cursor: pointer; font: inherit; font-size: 12px; line-height: 18px;
        background: transparent; color: var(--dsw-alias-label-primary); box-shadow: inset 0 0 0 .5px var(--dsw-alias-border-l3);
      }
      .dsh-admin-workspace button:hover:not(:disabled),
      .dsh-admin-workspace button[aria-expanded=true] { background: var(--dsw-alias-interactive-bg-hover); }
      .dsh-admin-workspace button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .dsh-admin-workspace button:disabled { cursor: not-allowed; opacity: .4; }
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
            workspace: 'Admin workspace', change: 'Switch', changeLabel: 'Switch admin workspace', switching: 'Switching…', loading: 'Loading workspace…',
            readFailed: 'Could not load the current workspace.', retry: 'Retry',
            openFirst: 'Open Administrator mode from the sidebar, then return here to switch workspaces.',
            localOnly: 'Switch the administrator session back to local execution first.',
            missingOrigin: 'Before sending the first message, add the original workspace back in the sidebar:',
            queued: 'Send or remove queued messages before switching workspaces.',
            busy: 'Wait for the administrator task to finish before switching.',
            switchDenied: 'Only the profile owner can switch the admin workspace.',
            unavailable: 'That workspace is no longer available. Choose another one.',
            switchFailed: 'Could not confirm the change. Check the current workspace and try again.',
          },
          zh: {
            title: '管理员模式', opening: '正在打开管理员模式…',
            failed: '无法打开管理员模式，请重试。',
            accessDenied: '当前身份没有权限打开管理员模式。',
            workspaceRequired: '请先在侧栏点击「添加工作区」，再打开管理员模式。',
            workspace: '管理员工作区', change: '切换', changeLabel: '切换管理员工作区', switching: '切换中…', loading: '正在读取工作区…',
            readFailed: '无法读取当前工作区。', retry: '重试',
            openFirst: '请先从侧栏打开「管理员模式」，再返回此处切换工作区。',
            localOnly: '请先将管理员会话切回本机执行。',
            missingOrigin: '发送首条消息前，请先在侧栏重新添加原工作区：',
            queued: '请先处理或移除排队的消息，再切换工作区。',
            busy: '请等管理员任务结束后再切换工作区。',
            switchDenied: '只有当前配置的所有者能切换管理员工作区。',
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

        function WorkspaceSettings({ useSessions, useWorkspaces, useRemoteAccess, renderFactorySlot, t }) {
          const { sessionId } = target
          const anchorRef = React.useRef(null)
          const [open, setOpen] = React.useState(false)
          const [pending, setPending] = React.useState(false)
          const [error, setError] = React.useState(null)
          const allowed = useRemoteAccess('session/create')
          // This is a global page. The session's original grouping directory does not follow a switch.
          const exists = useSessions(state => !!state.byId[sessionId])
          const cwd = useSessions(state => state.projectionsBySession[sessionId]?.values.workingDirectory)
          const original = useSessions(state => state.byId[sessionId]?.blank ? state.byId[sessionId].cwd : undefined)
          const selectedId = useWorkspaces(state => state.items.find(item => item.path === cwd)?.workspaceId)
          const empty = useWorkspaces(state => state.phase === 'ready' && !state.items.length)
          const detached = useWorkspaces(state => original && state.phase === 'ready'
            && !state.items.some(item => item.sessionIds.includes(sessionId)))
          const refresh = React.useCallback(() => {
            setError(null)
            ctx.sessions.refreshProjections(sessionId).catch(() => setError('readFailed'))
          }, [sessionId])
          React.useEffect(() => { if (allowed && exists) refresh() }, [allowed, exists, refresh])

          const blocked = useSessions(state => {
            const session = state.byId[sessionId]
            if (!session) return state.phase !== 'ready' ? 'loading' : empty ? 'workspaceRequired' : 'openFirst'
            const projection = state.projectionsBySession[sessionId]
            if (projection?.state === 'error' || error === 'readFailed') return 'readFailed'
            if (!projection || projection.state === 'loading') return 'loading'
            const { workingDirectory, workingDirectoryHost, inbox } = projection.values
            if (!workingDirectory) return projection.state === 'idle' ? 'loading' : 'openFirst'
            if (workingDirectoryHost) return 'localOnly'
            if (inbox?.['next-turn'].length || inbox?.['next-step'].some(message => message.source.kind === 'user')) return 'queued'
            if (session.running) return 'busy'
          })
          React.useEffect(() => { if (blocked) setOpen(false) }, [blocked])
          if (!allowed) return null

          async function pick(workspaceId) {
            setOpen(false)
            setError(null)
            if (!anchorRef.current || blocked || pending || workspaceId === selectedId) return
            setPending(true)
            try {
              // Check any in-flight local submission without opening or retaining the conversation.
              const binding = ctx.sessions.binding(sessionId)
              if (binding) {
                const input = ctx.get('conversation')?.input.for(binding.ctx).state.getSnapshot()
                if (input?.queue.length) return setError('queued')
                if (binding.session.getSnapshot().pendingSubmissions.length
                  || (input && input.phase !== 'plain' && input.phase !== 'claimed')) return setError('busy')
              }
              await requestAdmin(workspaceId)
            } catch (cause) {
              const code = cause?.rpcError?.code
              setError(code === 'workspace/not-found' ? 'unavailable' : code === 'session/agent-busy' ? 'busy'
                : code === 'admin-mode/input-pending' ? 'queued' : code === 'remote-access/denied' ? 'switchDenied' : 'switchFailed')
            } finally {
              setPending(false)
            }
          }

          const retry = blocked === 'readFailed'
          const path = !retry && cwd
          return h('div', { className: 'dsh-admin-workspace' },
            h('style', null, workspaceCss),
            h('div', null, h('h4', null, t('workspace')),
              h('p', { role: retry ? 'alert' : 'status' }, path || t(blocked))),
            retry ? h('button', { type: 'button', onClick: refresh }, t('retry')) : h('button', {
              type: 'button', ref: anchorRef, disabled: !!blocked || pending, 'aria-label': t('changeLabel'),
              'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-busy': pending,
              onClick: () => { setError(null); setOpen(value => !value) },
            }, t(pending ? 'switching' : 'change')),
            path && blocked && h('p', { role: 'status' }, t(blocked)),
            detached && h('p', null, `${t('missingOrigin')} ${original}`),
            !blocked && error && h('p', { role: 'alert' }, t(error)),
            renderFactorySlot('workspace.picker', {
              open, anchorRef, selectedId, onPick: pick, onClose: () => setOpen(false),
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
          name: workspaceSlot, key: 'dsh-admin-mode', locale: namespace,
        }, WorkspaceSettings))
      },
    }
  },
})
