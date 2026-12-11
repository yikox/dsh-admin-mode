import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { resolveWorkspace, sameSessionHeader } from './tool-support.js'

const MAX_COPY_BYTES = 8 * 1024 * 1024
const MAX_COPY_TURNS = 2_000

async function projectRoot(cwd) {
  if (!isAbsolute(cwd ?? '')) throw new Error('The conversation has no verified workspace directory.')
  return realpath(cwd).catch(error => {
    throw new Error('Could not verify the workspace directory.', { cause: error })
  })
}

async function verifyDestination(registry, workspace, path, title) {
  if (await workspace.status() !== 'ok' || await projectRoot(path) !== path
    || registry.get(workspace.id) !== workspace || workspace.path !== path || workspace.title !== title) {
    throw new Error('The target workspace changed or its directory is unavailable. No copy was started.')
  }
}

function visibleContent(content) {
  const result = []
  for (const block of content) {
    if (block.type === 'text' && block.text.length > 0) result.push({ type: 'text', text: block.text })
    if (block.type === 'image' || block.type === 'file') {
      result.push({ type: block.type, attachment: structuredClone(block.attachment) })
    }
  }
  return result
}

// Import only completed human chat. Build fresh events instead of inheriting the source log:
// a fork seed would replay its working-directory, permissions, inbox, and other runtime state.
function conversationCopy(records, signal) {
  const events = []
  let title = '会话副本'
  let turn = 0
  let pending = []
  let time = 0
  let bytes = 0
  const add = (type, at, data, surface = false) => {
    time = Math.max(time, at)
    const event = { type, seq: events.length, time, data, ...(surface ? { surfaceOp: 'append' } : {}) }
    bytes += Buffer.byteLength(JSON.stringify(event))
    if (bytes > MAX_COPY_BYTES) throw new Error('The chat history exceeds the 8 MiB copy limit. No copy was started.')
    events.push(event)
  }
  for (const event of records) {
    signal.throwIfAborted()
    if (event.type === 'session/title') {
      title = event.data.title
    } else if (event.type === 'turn/end') {
      if (event.data.reason.kind === 'completed') {
        for (const { prompt, reply } of pending) {
          if (++turn > MAX_COPY_TURNS) throw new Error('The chat history exceeds the 2,000-turn copy limit. No copy was started.')
          const step = 1
          const position = { turn, step }
          add('turn/start', prompt.time, { turn })
          add('step/start', prompt.time, position)
          if (turn === 1) {
            // Same empty protected surface head as the native chat importer.
            add('system/message', prompt.time, { ...position, message: {
              id: randomUUID(), role: 'system', content: [], source: { kind: 'system-prompt' },
            } }, true)
          }
          add('user/message', prompt.time, { id: randomUUID(), role: 'user', content: prompt.content, source: { kind: 'user' } }, true)
          if (reply.content.length > 0) {
            add('assistant/message', reply.time, { ...position, stream: [], message: {
              id: randomUUID(), role: 'assistant', content: reply.content,
              source: { kind: 'model', provider: 'workspace-session-copy', model: 'workspace-session-copy' },
            } }, true)
          }
          add('step/end', event.time, position)
          add('turn/end', event.time, { turn, reason: { kind: 'completed' } })
        }
      }
      pending = []
    } else if (event.surfaceOp === 'append' && event.type === 'user/message' && event.data.source.kind === 'user') {
      const content = visibleContent(event.data.content)
      if (content.length) pending.push({ prompt: { time: event.time, content }, reply: { time: event.time, content: [] } })
    } else if (event.surfaceOp === 'append' && event.type === 'assistant/message' && pending.length > 0) {
      const { reply } = pending.at(-1)
      for (const block of visibleContent(event.data.message.content)) reply.content.push(block)
      reply.time = event.time
    }
  }
  if (turn === 0) throw new Error('There is no completed chat to copy yet. Finish a conversation turn first.')
  add('session/title', time, { title, messageSeqs: [], source: { kind: 'user' } })
  return { events, title, turns: turn }
}

export async function migrateSession(ctx, { header, targetWorkspace, signal, check }) {
  const sourceSessionId = header.id
  const workspace = await resolveWorkspace(ctx.workspaceRegistry, targetWorkspace)
  const { id: workspaceId, path, title: workspaceTitle } = workspace
  await verifyDestination(ctx.workspaceRegistry, workspace, path, workspaceTitle)
  check()

  const source = await ctx.sessionQuery.observeSession(sourceSessionId, { signal, projectionMode: 'none' })
  let copy
  try {
    if (!sameSessionHeader(header, source.header)) throw new Error('The source conversation changed while it was being checked.')
    // A child’s inherited prefix belongs to its parent, not to the child exchange being copied.
    const events = header.origin === 'subagent' ? source.events.slice(source.inheritedEventCount) : source.events
    copy = conversationCopy(events, signal)
  } finally {
    source[Symbol.dispose]()
  }

  await verifyDestination(ctx.workspaceRegistry, workspace, path, workspaceTitle)
  check()
  const sessionId = `session-${randomUUID()}`
  // Prepare validates the regenerated log without publishing or starting an Agent.
  const prepared = ctx.sessions.prepare(sessionId, { meta: { cwd: path, isSeeded: false }, seed: copy.events })
  signal.throwIfAborted()
  const handle = await ctx.sessionPersistence.create(prepared.header, { signal })
  try {
    try {
      await handle.append(copy.events)
      await handle.flush()
    } finally {
      await handle.close()
    }
  } catch (error) {
    throw new Error(`Copy ${sessionId} could not be verified after storage was opened. Check for that ID before retrying.`, { cause: error })
  }

  try {
    await workspace.attachSession(sessionId)
    if (ctx.workspaceRegistry.get(workspaceId) !== workspace || !workspace.sessionIds.includes(sessionId)) {
      throw new Error('The target membership no longer contains the copy.')
    }
  } catch (error) {
    throw new Error(`Copy was stored as ${sessionId}, but assignment to the target workspace could not be verified. Refresh the sidebar and search for this exact ID before retrying.`, { cause: error })
  }

  try {
    ctx.get('sessionProjectionCache')?.coldSnapshot(prepared.header, 0, copy.events)
  } catch (error) {
    ctx.logger.warn('session_migrate: the copy was stored, but its title cache could not be refreshed', error)
  }
  try {
    ctx.emit('api-session/added', {
      sessionId, cwd: path, agentAvailable: false, running: false, blank: false,
      formatStatus: 'current', updatedAt: prepared.header.createdAt,
      projections: { kind: 'cached', asOfSeq: copy.events.length - 1, values: { title: copy.title } },
    })
  } catch (error) {
    ctx.logger.warn('session_migrate: the copy was attached, but the session list could not be notified', error)
  }
  return { sourceSessionId, sessionId, workspaceId, workspaceTitle, title: copy.title, copiedExchanges: copy.turns }
}
