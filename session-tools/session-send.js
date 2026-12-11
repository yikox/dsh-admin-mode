import { createHash, randomUUID } from 'node:crypto'
import { checkArgs, exactId, object, output, sameSessionHeader, string } from './tool-support.js'

// Old Workbench and plugin receipts use this source and hash. Keep retries idempotent.
const RELAY_SOURCE = 'project-session-dispatch'
const MAX_TEXT = 16_000
const MAX_RECEIPT_EVENTS = 20_000
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')

function boundedText(value, limit) {
  return typeof value === 'string' && value.length <= limit && !value.includes('\0') && value.trim().length > 0
}

async function findReceipt(ctx, header, caller, requestId, contentHash, signal) {
  const view = await ctx.sessionQuery.observeSession(header.id, { signal, projectionMode: 'none' })
  try {
    signal.throwIfAborted()
    const { events, inheritedEventCount: inherited, cursor } = view
    if (!sameSessionHeader(header, view.header) || !Number.isSafeInteger(inherited) || inherited < 0
      || !Number.isSafeInteger(cursor) || cursor !== events.length - 1 || inherited > events.length) {
      throw new Error('Cannot verify the target’s receipt history. Nothing was sent.')
    }
    const first = Math.max(inherited, events.length - MAX_RECEIPT_EVENTS)
    for (let i = events.length - 1; i >= first; i--) {
      signal.throwIfAborted()
      const event = events[i]
      const messages = event.type === 'agent/inbox/spliced' ? event.data.inserted
        : event.type === 'user/message' ? [event.data] : []
      for (const message of messages ?? []) {
        const source = message.source
        if (source?.kind !== RELAY_SOURCE || source.callerSessionId !== caller.id || source.requestId !== requestId) continue
        if (source.contentHash !== contentHash) throw new Error('This requestId already belongs to different text. Nothing was sent.')
        if (typeof message.id !== 'string') throw new Error('Cannot verify the recorded message ID. Nothing was sent.')
        return { cursor, messageId: message.id }
      }
    }
    if (first !== inherited) throw new Error('Cannot verify that this request is new within the receipt scan limit. Nothing was sent.')
    return { cursor }
  } finally {
    view[Symbol.dispose]()
  }
}

export function createSessionSendTool(ctx, { accessFor, readSessionHeader }) {
  return {
    name: 'session_send',
    description: 'Send one message by exact Session ID, across workspaces. An unopened ordinary conversation can be resumed; a busy conversation receives the message in its next-turn queue, not as steering. The target uses its own DSH permissions. This is an agent relay, not new human authorization. Acknowledgment means the message was queued, not that the task succeeded. Use send_message to address a subagent.',
    parameters: object({
      sessionId: { ...string, description: 'Exact target Session ID from session_list or the sidebar.' },
      requestId: { ...string, minLength: 1, maxLength: 256, description: 'Unique ID for this send. On an uncertain result retry only with this same ID and exactly the same text.' },
      text: { ...string, minLength: 1, maxLength: 16_000, description: 'The complete message to send.' },
    }),
    output: output({
      sessionId: string,
      requestId: string,
      messageId: string,
      accepted: { type: 'boolean', const: true },
      duplicate: { type: 'boolean', description: 'True when an earlier send was found and nothing was resent.' },
    }),
    async execute(args, exec, signal) {
      checkArgs(args, ['sessionId', 'requestId', 'text'])
      const sessionId = exactId(args.sessionId)
      const { requestId, text } = args
      if (!boundedText(requestId, 256) || !boundedText(text, MAX_TEXT)) throw new Error('Provide a requestId and nonblank text of at most 16000 characters.')
      const access = await accessFor(exec, signal)
      // DSH does not offer a delegated queue API with an Agent relay source.
      access.requireLocal('agent-to-session relay')
      const header = await readSessionHeader(sessionId, signal)
      if (header.origin === 'subagent') throw new Error('DSH owns child conversation delivery. Use send_message for a subagent.')
      const contentHash = hash(text)
      const receipt = () => findReceipt(ctx, header, access.caller, requestId, contentHash, signal)
      const result = (messageId, duplicate) => ({ accepted: true, duplicate, sessionId, requestId, messageId })
      let checked = await receipt()
      access.check()
      if (checked.messageId !== undefined) return result(checked.messageId, true)
      if (ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)) throw new Error('DSH does not run archived conversations. Unarchive the target before sending.')

      const resolved = await ctx.sessionController.resolveAgent(sessionId)
      access.check()
      if (resolved.error) throw resolved.error
      const { agent: target } = resolved
      if (checked.cursor !== target.session.seq - 1) checked = await receipt()
      access.check()
      if (checked.messageId !== undefined) return result(checked.messageId, true)
      // Neither another send nor a session append may race the receipt check and enqueue.
      if (ctx.agents.get(sessionId) !== target || ctx.sessions.get(sessionId) !== target.session
        || !sameSessionHeader(header, target.session.header) || checked.cursor !== target.session.seq - 1) {
        throw new Error('The target history changed. Nothing was sent; retry with the same requestId and text.')
      }
      if (ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)) throw new Error('DSH does not run archived conversations. Unarchive the target before sending.')
      const message = {
        id: randomUUID(), role: 'user', content: [{ type: 'text', text }],
        source: { kind: RELAY_SOURCE, form: 'relay', callerSessionId: access.caller.id, requestId, callId: exec.callId, contentHash, ownerRelay: true },
      }
      try {
        target.followup(message)
      } catch (cause) {
        throw new Error('The send result could not be verified. If retrying, use the same requestId and exactly the same text.', { cause })
      }
      return result(message.id, false)
    },
  }
}
