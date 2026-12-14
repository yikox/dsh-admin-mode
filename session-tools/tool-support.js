import { isAbsolute } from 'node:path'

export const string = { type: 'string' }
export const integer = { type: 'integer' }
export const nullable = type => ({ oneOf: [type, { type: 'null' }] })
export const object = (properties, required = Object.keys(properties)) => ({
  type: 'object', properties, required, additionalProperties: false,
})
export const output = properties => ({
  schema: object(properties),
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
})

export function checkArgs(args, keys) {
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(key => !keys.includes(key))) {
    throw new Error('Invalid tool arguments.')
  }
}

export function exactId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(value)) {
    throw new Error('Use the exact Session ID from the session menu, not its title or URL.')
  }
  return value
}

export function displayTitle(title) {
  const name = typeof title === 'string' ? title.trim() : undefined
  if (title !== undefined && (!name || [...name].length > 120 || /[\p{Cc}\u2028\u2029]/u.test(title))) {
    throw new Error('Provide a nonblank display name of at most 120 characters on one line.')
  }
  return name
}

export async function resolveWorkspace(registry, selector, visible = () => true) {
  if (typeof selector !== 'string' || !selector.trim() || selector.length > 4_096 || selector.includes('\0')) {
    throw new Error('Provide an existing workspace name, ID, or absolute directory.')
  }
  // A canonical workspace path can end in whitespace; never silently redirect it to a sibling.
  const name = isAbsolute(selector) ? selector : selector.trim()
  if (isAbsolute(name)) {
    const workspace = await registry.resolveByPath(name).catch(error => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined
      throw error
    })
    if (workspace && visible(workspace)) return workspace
  } else {
    const byId = registry.get(name)
    if (byId && visible(byId)) return byId
    const matches = registry.list().filter(workspace => workspace.title === name && visible(workspace))
    if (matches.length === 1) return matches[0]
    if (matches.length > 1) throw new Error('More than one workspace has that name. Provide its exact ID or absolute directory.')
  }
  throw new Error('Target workspace not found. Choose an existing workspace.')
}

export function sameSessionHeader(expected, actual) {
  return actual != null && actual.id === expected.id && actual.origin === expected.origin
    && actual.cwd === expected.cwd && actual.createdAt === expected.createdAt && actual.parentSession === expected.parentSession
}

const globalResource = { kind: 'global' }

export function createToolGuards(ctx) {
  async function accessFor(exec, signal) {
    signal.throwIfAborted()
    const caller = exec.agent
    if (!caller || ctx.agents.get(caller.id) !== caller || ctx.sessions.get(caller.id) !== caller.session) {
      throw new Error('A live DSH conversation is required.')
    }
    const { openTurnStartSeq: start } = ctx.agents.turnBoundaryOf(caller.session)
    if (!Number.isSafeInteger(start)) throw new Error('Could not identify the current DSH turn.')
    const principals = new Set()
    function remember(principal) {
      if (!principal || typeof principal.kind !== 'string') throw new Error('Could not identify the DSH caller.')
      if (principal.kind !== 'owner') principals.add(principal)
    }
    const peer = ctx.invocation?.peer
    if (peer !== undefined) remember(peer.principal)
    const attributed = await collectTurnPrincipals(ctx, caller.session.header, start, signal, remember)
    if (!attributed && peer === undefined && principals.size === 0) {
      throw new Error('DSH did not identify the caller for this turn. Use a directly prompted conversation.')
    }
    function check() {
      signal.throwIfAborted()
      if (ctx.agents.get(caller.id) !== caller || ctx.sessions.get(caller.id) !== caller.session
        || ctx.agents.turnBoundaryOf(caller.session).openTurnStartSeq !== start) {
        throw new Error('The calling DSH turn changed.')
      }
    }
    function allows(action, resource = globalResource, args) {
      check()
      for (const principal of principals) {
        const decision = ctx.get('remoteAccess')?.decide({ principal, action, resources: [resource], ...(args === undefined ? {} : { args }) })
        if (decision?.kind !== 'allow') return false
      }
      return true
    }
    function require(action, resource, args) {
      if (!allows(action, resource, args)) throw new Error('DSH has not granted access to ' + action + ' for this target.')
    }
    function requireLocal(operation) {
      check()
      // Custom operations without a native delegated equivalent must not run as the host for a guest.
      if (principals.size > 0) throw new Error('DSH has no delegated authorization for ' + operation + '.')
    }
    check()
    return { caller, check, allows, require, requireLocal }
  }

  async function readSessionHeader(sessionId, signal) {
    const header = ctx.sessions.get(sessionId)?.header
      ?? (await ctx.sessionPersistence.stat(sessionId, { signal }))?.header
    signal.throwIfAborted()
    if (header?.id !== sessionId) throw new Error('Session not found. Check the exact Session ID.')
    return header
  }

  return { accessFor, readSessionHeader }
}

// Remote calls can finish before the Agent turn. DSH preserves the originating
// principal on admitted messages, not on the Agent or its workspace.
async function collectTurnPrincipals(ctx, header, at, signal, remember, seen = new Set(), child) {
  if (seen.has(header.id)) throw new Error('The DSH delegation ancestry is invalid.')
  seen.add(header.id)
  const observed = await ctx.sessionQuery.observeSession(header.id, { signal, projectionMode: 'none' })
  try {
    signal.throwIfAborted()
    if (!sameSessionHeader(header, observed.header)) throw new Error('The DSH caller changed.')
    const { events, inheritedEventCount } = observed
    if (!Number.isSafeInteger(inheritedEventCount) || inheritedEventCount < 0) throw new Error('Could not verify DSH event ownership.')
    if (child) {
      const edge = events.findLastIndex(event => event.type === 'subagent/catalog'
        && event.data.childId === child.id && event.data.childCreatedAt === child.createdAt
        && (event.data.mode === 'one-shot' || event.data.mode === 'continuable'))
      if (edge < inheritedEventCount || edge < 0) return false
      at = edge
      while (at >= inheritedEventCount && events[at].type !== 'turn/start') {
        if (events[at].type === 'turn/end') return false
        at--
      }
    }
    if (at < inheritedEventCount || events[at]?.type !== 'turn/start') throw new Error('Could not verify the DSH turn history.')
    function scanTurn(start) {
      const identity = { attributed: false, syntheticGoal: false, fromParent: false }
      for (let i = start + 1; i < events.length && events[i].type !== 'turn/end'; i++) {
        signal.throwIfAborted()
        if (events[i].type === 'turn/start') throw new Error('The DSH turn history changed.')
        if (events[i].type !== 'user/message') continue
        const source = events[i].data.source
        if (source?.principal !== undefined) {
          remember(source.principal)
          identity.attributed = true
        } else if (source?.kind === 'user' || source?.kind === 'retry') {
          if (header.origin !== 'subagent' || typeof source.rpcId === 'string') identity.attributed = true
        } else if (header.origin === 'subagent' && source?.kind === 'agent-message'
          && source.form === 'relay' && source.senderSessionId === header.parentSession) {
          identity.fromParent = true
        } else if (source?.kind === 'project-session-dispatch' && source.ownerRelay === true && header.origin !== 'subagent') {
          identity.attributed = true
        } else if (source?.kind === 'goal') {
          identity.syntheticGoal = true
        }
      }
      return identity
    }
    let identity = scanTurn(at)
    if (header.origin !== 'subagent') {
      // Native goal rounds carry no principal. A continuation can use the
      // preceding turn's authority, but cannot skip over an unattributed turn.
      while (!identity.attributed && identity.syntheticGoal) {
        do {
          signal.throwIfAborted()
          at--
        } while (at >= inheritedEventCount && events[at].type !== 'turn/start')
        if (at < inheritedEventCount) return false
        identity = scanTurn(at)
      }
      return identity.attributed
    }
    if (!identity.fromParent) return identity.attributed
    // Only the first owned turn is attributable to the immutable creation edge.
    // Later relays identify the sender, but not which of its turns authorized the message.
    if (events.findIndex((event, i) => i >= inheritedEventCount && event.type === 'turn/start') !== at) return identity.attributed
  } finally {
    observed[Symbol.dispose]()
  }
  const parentId = header.parentSession
  const parent = parentId && (ctx.sessions.get(parentId)?.header ?? (await ctx.sessionPersistence.stat(parentId, { signal }))?.header)
  if (parent?.id !== parentId || !parentId) return false
  return collectTurnPrincipals(ctx, parent, undefined, signal, remember, seen, header)
}
