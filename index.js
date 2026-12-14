const PRESET_ID = 'admin'
const SESSION_ID = 'session-dsh-admin-mode'
// Private picker intent, not a registered preset. DSH restores a blank admin session with the
// original workspaceId and agentPreset: 'admin'; that must never reset a user-selected directory.
const SWITCH_WORKSPACE = 'admin-switch-workspace'
const TITLE = '管理员模式'
const TARGET = Object.freeze({ sessionId: SESSION_ID, agentPreset: PRESET_ID })

export const inject = [
  'agentPresets', 'agents', 'sessionController', 'sessionData', 'sessionPersistence', 'sessions', 'workingDirectory', 'workspaceRegistry',
]

function remoteFailure(message, code = 'gateway/bad-request', details = {}) {
  return Object.assign(new Error(message), { isDSHRemoteError: true, code, details })
}

// Wrap only the relevant service instances; keep Cordis's ordinary caller binding.
function wrap(service, key, decorate) {
  const own = Object.getOwnPropertyDescriptor(service, key)
  const original = own ? own.value : Reflect.get(Object.getPrototypeOf(service), key)
  if (typeof original !== 'function') throw new Error(`Administrator mode: missing Host method ${key}`)
  const replacement = decorate(original)
  Object.defineProperty(service, key, { value: replacement, configurable: true, writable: true })
  return () => {
    if (Object.getOwnPropertyDescriptor(service, key)?.value !== replacement) return
    if (own) Object.defineProperty(service, key, own)
    else Reflect.deleteProperty(service, key)
  }
}

export function apply(ctx) {
  const controller = ctx.sessionController
  const registry = ctx.workspaceRegistry
  const presets = ctx.agentPresets
  const create = controller.create.bind(controller)
  const lifetime = new AbortController()
  let pending

  async function initialize() {
    const { signal } = lifetime
    const header = ctx.sessions.get(SESSION_ID)?.header
      ?? (await ctx.sessionPersistence.stat(SESSION_ID, { signal }))?.header
    signal.throwIfAborted()
    if (header !== undefined) {
      if (header.agentPreset !== PRESET_ID || header.origin === 'subagent' || header.isSeeded) {
        throw new Error('Administrator mode: the reserved session ID is already occupied.')
      }
      return TARGET
    }

    // Only first use needs a placement; never move a previously stored session.
    let workspace
    for (const candidate of registry.list()) {
      const status = await candidate.status()
      signal.throwIfAborted()
      if (status === 'ok' && registry.get(candidate.id) === candidate) {
        workspace = candidate
        break
      }
    }
    if (workspace === undefined) {
      throw remoteFailure('Register an available workspace before opening administrator mode.', 'admin-mode/workspace-required')
    }
    const result = await create({ ...TARGET, workspaceId: workspace.id })
    if (result.sessionId !== SESSION_ID || result.agentPreset !== PRESET_ID) {
      throw new Error('Administrator mode: the Host did not create the reserved session.')
    }
    signal.throwIfAborted()
    await controller.rename({ sessionId: SESSION_ID, title: TITLE })
    const session = ctx.sessions.get(SESSION_ID)
    if (session === undefined) throw new Error('Administrator mode: the new session did not become live.')
    await ctx.sessions.flush(session)
    signal.throwIfAborted()
    await registry.pinSession(SESSION_ID)
    return TARGET
  }

  function ensure() {
    pending ??= initialize().finally(() => { pending = undefined })
    return pending
  }

  async function switchWorkspace(workspaceId, requestSignal) {
    const workspace = registry.get(workspaceId)
    const unavailable = () => remoteFailure('Workspace is no longer available.', 'workspace/not-found', { workspaceId })
    if (!workspace) throw unavailable()
    const { agent, error } = await controller.resolveAgent(SESSION_ID)
    if (error) throw error
    const { header } = agent.session
    if (header.id !== SESSION_ID || header.agentPreset !== PRESET_ID || header.origin || header.isSeeded
      || presets.presetForSession(agent.session) !== PRESET_ID) {
      throw remoteFailure('Invalid administrator session.')
    }

    // Claim idle synchronously. New prompts wait for the directory and its write boundary to move together.
    try {
      return agent.runMaintenance(async signal => {
        const control = AbortSignal.any([requestSignal, lifetime.signal, signal])
        control.throwIfAborted()
        const current = await registry.resolveByPath(workspace.path).catch(() => undefined)
        if (current !== workspace || registry.get(workspaceId) !== workspace) throw unavailable()
        if (ctx.workingDirectory.host(agent.session)) {
          throw remoteFailure('Switch to the local execution host first.')
        }
        const { nextTurn, nextStep } = agent.inbox
        if (nextTurn.length || nextStep.some(message => message.source.kind === 'user')) {
          throw remoteFailure('Resolve pending input before switching.', 'admin-mode/input-pending')
        }
        const previous = ctx.workingDirectory.get(agent.session)
        const directory = await ctx.workingDirectory.set(agent, workspace.path, control)
        // The destination may have been unregistered or redirected during filesystem validation.
        if (directory !== workspace.path || registry.get(workspaceId) !== workspace) {
          await ctx.workingDirectory.set(agent, previous, signal)
          await ctx.sessions.flush(agent.session)
          throw unavailable()
        }
        await ctx.sessions.flush(agent.session)
      })
    } catch {
      // runMaintenance throws synchronously only when another task owns the agent.
      throw remoteFailure('Administrator session is busy.', 'session/agent-busy', { reason: 'active work' })
    }
  }

  function seed() {
    if (lifetime.signal.aborted) return
    void ensure().catch(error => {
      if (!lifetime.signal.aborted) ctx.logger.warn(`Administrator mode: ${error.message}`)
    })
  }

  ctx.effect(function* () {
    // Both new Agents and forks pass here. A fork is stored before agents.createFromData runs.
    yield wrap(ctx.sessionData, 'create', original => async function (...args) {
      const [headerOrId, metaOrOptions, options] = args
      const byId = typeof headerOrId === 'string'
      const meta = byId ? metaOrOptions : headerOrId
      const sessionId = byId ? headerOrId : headerOrId.id
      const seed = (byId ? options : metaOrOptions)?.seed
      const createsAdmin = meta?.agentPreset === PRESET_ID
      const inheritsAdmin = seed?.some(event => event.type === 'agent-preset/selected' && event.data.agentPreset === PRESET_ID)
      const isSubagent = meta?.origin === 'subagent'
      const reserved = sessionId === SESSION_ID
      const validAdmin = createsAdmin && !meta.isSeeded && !meta.origin && !seed?.length
      if (reserved ? validAdmin : !createsAdmin && !inheritsAdmin) {
        return original.apply(this, args)
      }
      // Standard delegation stays available inside the admin tree, but a child
      // never claims the reserved ordinary Session ID.
      if (!reserved && isSubagent && meta.parentSession !== undefined) {
        const parent = ctx.agents.get(meta.parentSession)
        if (parent && presets.composedPreset(parent.ctx) === PRESET_ID) return original.apply(this, args)
      }
      throw remoteFailure('管理员模式只有一个独立会话。请使用左侧的「管理员模式」。')
    })
    // The first turn after resuming an unassigned Session now records its resolved default.
    yield wrap(presets, 'resolve', original => async function (requested) {
      if (requested === undefined && presets.defaultId === PRESET_ID) {
        requested = presets.config.default
        if (!requested || requested === PRESET_ID) throw remoteFailure('请先选择普通会话的默认预设。')
      }
      return original.call(this, requested)
    })
    yield wrap(presets, 'select', original => async function (agent, requested) {
      if ((requested === PRESET_ID) !== (agent.id === SESSION_ID)) {
        throw remoteFailure('请从左侧的「管理员模式」打开管理员会话；普通会话与管理员会话不能互相转换。')
      }
      return original.call(this, agent, requested)
    })
    // Keep this dedicated preset in the registry and plugin inventory, not in
    // the ordinary New Session and default-preset pickers that share this roster.
    yield wrap(presets, 'remoteExportList', original => async function () {
      const roster = await original.call(this)
      const adminIsDefault = roster.presets.some(row => row.id === PRESET_ID && row.isDefault)
      const ordinary = roster.presets.filter(row => row.id !== PRESET_ID)
      return {
        ...roster,
        presets: adminIsDefault ? ordinary.map(row => ({ ...row, isDefault: row.id === presets.config.default })) : ordinary,
      }
    })
    yield wrap(controller, 'create', original => async function (request) {
      const { sessionId, agentPreset, ...placement } = request
      const switching = sessionId === SESSION_ID && agentPreset === SWITCH_WORKSPACE
      if (agentPreset === PRESET_ID || switching) {
        if (sessionId !== SESSION_ID) {
          throw remoteFailure('管理员会话不能通过普通新建操作创建。请从左侧的「管理员模式」打开。')
        }
        const callCtx = this.ctx
        const invocation = callCtx && 'invocation' in callCtx ? callCtx.invocation : undefined
        // A workspace change grants write access there. Accept only a direct owner UI request, never a tool call.
        if ((invocation || switching) && invocation?.peer?.principal.kind !== 'owner') {
          throw remoteFailure('Only the profile owner can open administrator mode.', 'remote-access/denied', {
            action: 'session/create', reason: 'administrator-mode-owner-only',
          })
        }
        if (placement.cwd !== undefined) throw remoteFailure('Choose a registered workspace, not a directory path.')
        if (switching) {
          if (invocation.request.namespace !== 'session' || invocation.request.method !== 'create' || !placement.workspaceId) {
            throw remoteFailure('Use the administrator workspace picker.')
          }
          await switchWorkspace(placement.workspaceId, invocation.signal)
          return TARGET
        }
        const target = await ensure()
        lifetime.signal.throwIfAborted()
        if (registry.archivedSessionIds.includes(SESSION_ID)) await registry.unarchiveSession(SESSION_ID)
        await registry.pinSession(SESSION_ID)
        return target
      }
      // The built-in client can nominate a blank admin row for normal reuse.
      // Drop that candidate without modifying the session or its draft.
      if (sessionId !== SESSION_ID) return original.call(this, request)
      return original.call(this, { ...placement, ...(agentPreset === undefined ? {} : { agentPreset }) })
    })
    yield () => lifetime.abort()
    const ready = ctx.get('appReady')
    if (ready) yield ready.onReady(seed)
    yield ctx.on('app-boot/config-reload', seed)
  }, 'singleton administrator conversation')
}
