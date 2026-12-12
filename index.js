import { installComputerUse } from './computer-use.js'

const PRESET_ID = 'admin'
const SESSION_ID = 'session-dsh-admin-mode'
const TITLE = '管理员模式'
const TARGET = Object.freeze({ sessionId: SESSION_ID, agentPreset: PRESET_ID })

export const inject = [
  'agentLoop', 'agentPresets', 'agents', 'sessionController', 'sessionPersistence', 'sessions', 'workspaceRegistry',
]

function remoteFailure(message, code = 'gateway/bad-request', details = {}) {
  return Object.assign(new Error(message), { isDSHRemoteError: true, code, details })
}

// rc.5 has no admission hook for session creation or preset selection.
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
  installComputerUse(ctx, TARGET)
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

  function seed() {
    if (lifetime.signal.aborted) return
    void ensure().catch(error => {
      if (!lifetime.signal.aborted) ctx.logger.warn(`Administrator mode: ${error.message}`)
    })
  }

  ctx.effect(function* () {
    yield wrap(ctx.agents, 'create', original => async function (options) {
      const { sessionId, meta, seed } = options
      const createsAdmin = meta?.agentPreset === PRESET_ID
      const inheritsAdmin = seed?.some(event => event.type === 'agent-preset/selected' && event.data.agentPreset === PRESET_ID)
      const isSubagent = meta?.origin === 'subagent'
      const reserved = sessionId === SESSION_ID
      if (reserved ? createsAdmin && !meta.isSeeded && !isSubagent : !createsAdmin && !inheritsAdmin) {
        return original.call(this, options)
      }
      // Standard delegation stays available inside the admin tree, but a child
      // never claims the reserved ordinary Session ID.
      if (!reserved && isSubagent && meta.parentSession !== undefined) {
        const parent = ctx.agents.get(meta.parentSession)
        if (parent && presets.composedPreset(parent.ctx) === PRESET_ID) return original.call(this, options)
      }
      throw remoteFailure('管理员模式只有一个独立会话。请使用左侧的「管理员模式」。')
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
      if (agentPreset === PRESET_ID) {
        if (sessionId !== SESSION_ID) {
          throw remoteFailure('管理员会话不能通过普通新建操作创建。请从左侧的「管理员模式」打开。')
        }
        const callCtx = this.ctx
        const peer = callCtx && 'invocation' in callCtx ? callCtx.invocation?.peer : undefined
        if (peer !== undefined && peer.principal.kind !== 'owner') {
          throw remoteFailure('Only the profile owner can open administrator mode.', 'remote-access/denied', {
            action: 'session/create', reason: 'administrator-mode-owner-only',
          })
        }
        const target = await ensure()
        lifetime.signal.throwIfAborted()
        if (registry.archivedSessionIds.includes(SESSION_ID)) await registry.unarchiveSession(SESSION_ID)
        await registry.pinSession(SESSION_ID)
        return target
      }
      // The built-in client can nominate a blank admin row for normal reuse.
      // Drop that candidate without modifying the session or its draft.
      const ordinaryDefault = agentPreset === undefined && presets.defaultId === PRESET_ID ? presets.config.default : undefined
      if (sessionId !== SESSION_ID && ordinaryDefault === undefined) return original.call(this, request)
      const ordinaryPreset = agentPreset ?? ordinaryDefault
      return original.call(this, {
        ...placement,
        ...(sessionId === undefined || sessionId === SESSION_ID ? {} : { sessionId }),
        ...(ordinaryPreset === undefined ? {} : { agentPreset: ordinaryPreset }),
      })
    })
    yield () => lifetime.abort()
    const ready = ctx.get('appReady')
    if (ready) yield ready.onReady(seed)
    yield ctx.on('app-boot/config-reload', seed)
  }, 'singleton administrator conversation')
}
