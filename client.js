window.__ModuleLoader__.load({
  id: 'dsh-admin-mode',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const slot = 'sidebar.session.action'
    const namespace = 'local-admin-mode'
    const target = { sessionId: 'session-dsh-admin-mode', agentPreset: 'admin' }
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
          },
          zh: {
            title: '管理员模式', opening: '正在打开管理员模式…',
            failed: '无法打开管理员模式，请重试。',
            accessDenied: '当前身份没有权限打开管理员模式。',
            workspaceRequired: '请先在侧栏点击「添加工作区」，再打开管理员模式。',
          },
        }))
        const t = ctx.locale.bind(namespace)
        const subscribe = listener => ctx.locale.subscribe(listener)
        const snapshot = () => ctx.locale.getSnapshot()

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
              const id = await ctx.sessions.create(target)
              if (id !== target.sessionId) throw new Error('The reserved administrator session was not returned.')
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
      },
    }
  },
})
