import { checkArgs, exactId, integer, nullable, object, output, sameSessionHeader, string } from './tool-support.js'

const DEFAULT_LIST_LIMIT = 20
const MAX_LIST_LIMIT = 50
const OUTPUT_LIMIT = 12_000

export function createSessionReadTools(ctx, { accessFor, readSessionHeader }) {
  return [
    {
      name: 'session_list',
      description: 'List DSH conversations visible to the caller across all workspaces, most recently active first. Returns titles, Session IDs, and running status without reading chat messages or opening sessions. Includes archived conversations that DSH still lists.',
      parameters: object({
        limit: { ...integer, description: `Page size from 1 to ${MAX_LIST_LIMIT}; defaults to ${DEFAULT_LIST_LIMIT}.` },
        offset: { ...integer, description: 'Use nextOffset from the previous page; omit for the first page.' },
      }, []),
      output: output({
        items: { type: 'array', items: object({ sessionId: string, title: nullable(string), running: { type: 'boolean' } }) },
        nextOffset: nullable(integer),
      }),
      async execute(args, exec, signal) {
        checkArgs(args, ['limit', 'offset'])
        const { limit = DEFAULT_LIST_LIMIT, offset = 0 } = args
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) {
          throw new Error(`limit must be an integer from 1 to ${MAX_LIST_LIMIT}.`)
        }
        if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('offset must be a nonnegative integer.')

        const access = await accessFor(exec, signal)
        access.require('session/list', undefined, { _request: {} })
        const { items: rows } = await ctx.sessionController.list({}, signal)
        access.require('session/list', undefined, { _request: {} })
        const items = []
        let toSkip = offset
        let nextOffset = null
        for (const row of rows) {
          if (!access.allows('session/list', { kind: 'session', id: row.sessionId })) continue
          if (toSkip > 0) {
            toSkip--
            continue
          }
          if (items.length === limit) {
            nextOffset = offset + items.length
            break
          }
          const title = row.projections?.values.title
          items.push({ sessionId: row.sessionId, title: typeof title === 'string' ? title : null, running: row.running })
        }
        return { items, nextOffset }
      },
    },
    {
      name: 'session_observe',
      description: 'Read state, wait for a turn, or read recorded assistant text by exact Session ID, across workspaces. Access follows DSH authorization. Read-only; does not start or stop work. A turn ending does not prove its task succeeded.',
      parameters: object({
        sessionId: { ...string, description: 'Exact Session ID from session_list or the sidebar.' },
        action: { ...string, enum: ['state', 'wait', 'output'], description: 'state (default) checks status; wait waits for the selected open turn or returns immediately if none; output reads recorded assistant text (a bounded tail), not live stream chunks, reasoning, or tool logs.' },
        turn: { ...integer, minimum: 1, description: 'Exact turn number returned by this tool. Omit for the latest turn. Pass the number returned by wait to fetch the same turn’s output.' },
        timeoutMs: { ...integer, minimum: 1, maximum: 30_000, description: 'For wait only, 1–30000 ms. Defaults to 15000 ms.' },
      }, ['sessionId']),
      output: output({
        sessionId: string,
        running: { type: 'boolean', description: 'Whether the session has an active driver, possibly for a different turn.' },
        turn: nullable(integer),
        endReason: { ...nullable(string), description: 'The selected turn’s recorded end-reason kind, or null if no end was observed.' },
        timedOut: { type: 'boolean' },
        output: nullable(object({ text: string, truncated: { type: 'boolean' } })),
      }),
      async execute(args, exec, signal) {
        checkArgs(args, ['sessionId', 'action', 'turn', 'timeoutMs'])
        const sessionId = exactId(args.sessionId)
        const { action = 'state', turn, timeoutMs = 15_000 } = args
        if (!['state', 'wait', 'output'].includes(action)) throw new Error('Action must be state, wait, or output.')
        if (turn !== undefined && (!Number.isSafeInteger(turn) || turn < 1)) throw new Error('Turn must be a positive integer.')
        if (args.timeoutMs !== undefined && (action !== 'wait' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)) {
          throw new Error('Provide a wait timeout from 1 to 30000 ms, or omit timeoutMs.')
        }
        const access = await accessFor(exec, signal)
        if (action === 'wait' && sessionId === access.caller.id) {
          throw new Error('The current conversation cannot wait for itself to finish. Use state or output instead.')
        }
        const resource = { kind: 'session', id: sessionId }
        const control = action === 'wait' ? { sessionId, timeoutMs } : { sessionId }
        if (action !== 'output') access.require('session/' + action, resource, { request: control })
        access.require('session/events', resource)
        const header = await readSessionHeader(sessionId, signal)
        const address = header.origin === 'subagent'
          ? { kind: 'subagent', childSessionId: sessionId, parentSessionId: exactId(header.parentSession), mode: 'unknown' }
          : { kind: 'session', sessionId }
        const request = { address, maxMessages: 1 }
        function verifyAccess() {
          if (action !== 'output') access.require('session/' + action, resource, { request: control })
          access.require('session/events', resource, { request })
        }
        verifyAccess()
        // Child histories use DSH's durable parent-address validation.
        if (address.kind === 'subagent') await ctx.sessionController.events(request, signal)
        const result = await observeSession(ctx, { header, action, turn, timeoutMs, signal, verifyAccess })
        verifyAccess()
        return result
      },
    },
  ]
}

function assertSameSession(expected, actual) {
  if (!sameSessionHeader(expected, actual)) {
    throw new Error('The target conversation changed while it was being observed.')
  }
}

function attachedAgent(ctx, header) {
  const session = ctx.sessions.get(header.id)
  if (!session) return undefined
  assertSameSession(header, session.header)
  const agent = ctx.agents.get(header.id)
  return agent?.session === session ? agent : undefined
}

async function waitForTurn(ctx, agent, turn, timeoutMs, signal) {
  signal.throwIfAborted()
  const { promise, resolve, reject } = Promise.withResolvers()
  const dispose = []
  const abort = () => reject(signal.reason)
  let timer
  try {
    dispose.push(ctx.on('session/event', (session, event) => {
      if (session === agent.session && event.type === 'turn/end' && event.data.turn === turn) resolve(false)
    }))
    dispose.push(ctx.on('agent/status', ({ agent: target, status }) => {
      if (target === agent && status === 'idle') resolve(false)
    }))
    dispose.push(ctx.on('session/disposed', session => {
      if (session === agent.session) resolve(false)
    }))
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    timer = setTimeout(() => resolve(true), timeoutMs)
    return await promise
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    for (const stop of dispose) stop()
  }
}

function turnRange(events, requested, signal) {
  let turn = requested
  let end = events.length
  let endReason = null
  for (let i = events.length - 1; i >= 0; i--) {
    signal.throwIfAborted()
    const event = events[i]
    if (event.type === 'turn/end' && (turn === undefined || event.data.turn === turn)) {
      turn = event.data.turn
      end = i
      endReason = event.data.reason.kind
    }
    if (event.type === 'turn/start' && (turn === undefined || event.data.turn === turn)) {
      return { turn: event.data.turn, endReason, start: i, end }
    }
  }
  if (turn !== undefined) throw new Error('The requested turn was not found in the target conversation.')
  return null
}

// Return a bounded tail so long runs still include their concluding reply.
function assistantText(events, range, signal) {
  const blocks = []
  let remaining = OUTPUT_LIMIT
  for (let i = range.end - 1; i > range.start; i--) {
    signal.throwIfAborted()
    const event = events[i]
    if (event.type !== 'assistant/message' || event.surfaceOp !== 'append' || event.data.turn !== range.turn) continue
    const content = event.data.message.content
    for (let j = content.length - 1; j >= 0; j--) {
      const block = content[j]
      if (block.type !== 'text' || block.text.length === 0) continue
      const available = remaining - (blocks.length ? 2 : 0)
      if (block.text.length > available) {
        if (available > 0) {
          let start = block.text.length - available
          // Do not split a surrogate pair when truncating the retained tail.
          const unit = block.text.charCodeAt(start)
          if (unit >= 0xdc00 && unit <= 0xdfff) start++
          if (start < block.text.length) blocks.push(block.text.slice(start))
        }
        return { text: blocks.reverse().join('\n\n'), truncated: true }
      }
      blocks.push(block.text)
      remaining = available - block.text.length
    }
  }
  return { text: blocks.reverse().join('\n\n'), truncated: false }
}

async function observeSession(ctx, { header, action, turn, timeoutMs, signal, verifyAccess }) {
  verifyAccess()
  let timedOut = false
  if (action === 'wait') {
    const agent = attachedAgent(ctx, header)
    if (agent) {
      const boundary = ctx.agents.turnBoundaryOf(agent.session)
      turn ??= boundary.lastTurn || undefined
      if (agent.status === 'running' && boundary.openTurnStartSeq !== null && turn === boundary.lastTurn) {
        // Pin the open turn. Queued messages may start another turn before our read returns.
        // No await between reading the native boundary and installing the listeners.
        timedOut = await waitForTurn(ctx, agent, turn, timeoutMs, signal)
        verifyAccess()
      }
    }
  }

  const observed = await ctx.sessionQuery.observeSession(header.id, { signal, projectionMode: 'none' })
  try {
    signal.throwIfAborted()
    assertSameSession(header, observed.header)
    const events = observed.events
    const range = turnRange(events, turn, signal)
    return {
      sessionId: header.id,
      running: attachedAgent(ctx, header)?.status === 'running',
      turn: range?.turn ?? null,
      endReason: range?.endReason ?? null,
      timedOut,
      output: action === 'output' && range ? assistantText(events, range, signal) : null,
    }
  } finally {
    observed[Symbol.dispose]()
  }
}
