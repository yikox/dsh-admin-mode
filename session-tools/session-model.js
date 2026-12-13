import { checkArgs, exactId, nullable, object, output, sameSessionHeader, string } from './tool-support.js'

const choiceSchema = nullable(object({ provider: string, model: string, reasoningEffort: nullable(string) }))

function idOf(value, label) {
  if (typeof value !== 'string' || !value || value.length > 256 || value.trim() !== value || /[\p{Cc}\u2028\u2029]/u.test(value)) {
    throw new Error('Provide an exact ' + label + ' ID.')
  }
  return value
}

function choiceOf(selection) {
  return selection == null ? null : { provider: selection.provider, model: selection.model, reasoningEffort: selection.reasoningEffort ?? null }
}

function sameChoice(a, b) {
  return a === b || (a !== null && b !== null && a.provider === b.provider && a.model === b.model && a.reasoningEffort === b.reasoningEffort)
}

async function validateChoice(llm, choice, signal) {
  if (!llm.listProviders().some(item => item.id === choice.provider)
    || !(await llm.listModels(choice.provider)).some(item => item.id === choice.model)) {
    throw new Error('That exact provider and model are not available in DSH.')
  }
  signal.throwIfAborted()
  // Ask the adapter to validate the effort; keep omission as “follow adapter default”.
  await llm.resolveCallConfig(choice, signal)
  signal.throwIfAborted()
}

export function createSessionModelTool(ctx, { accessFor, readSessionHeader }) {
  return {
    name: 'session_model',
    description: 'Read a conversation’s next and last-used model, or set its next model by exact provider/model IDs, across workspaces. Set may load a closed ordinary conversation and applies to future model steps only; it does not send a message or change the global default. Switching providers may send future conversation context to the selected provider.',
    parameters: object({
      sessionId: { ...string, description: 'Exact Session ID. Omit for this conversation.' },
      action: { ...string, enum: ['get', 'set'], description: 'Default get. Set changes only the target’s next model selection.' },
      provider: { ...string, description: 'Exact provider ID, required for set.' },
      model: { ...string, description: 'Exact model ID, required for set.' },
      reasoningEffort: { ...string, description: 'For set only: exact effort ID supported by that model. Omit to follow the adapter default.' },
    }, []),
    output: output({
      sessionId: string,
      loaded: { type: 'boolean' },
      next: choiceSchema,
      lastUsed: choiceSchema,
      source: { ...string, enum: ['recorded', 'live', 'host-default', 'unknown'], description: 'Where next came from. A cold session without a recorded choice shows the host default separately labeled; null effort follows the adapter default.' },
    }),
    async execute(args, exec, signal) {
      checkArgs(args, ['sessionId', 'action', 'provider', 'model', 'reasoningEffort'])
      const { action = 'get', provider, model, reasoningEffort } = args
      if (action !== 'get' && action !== 'set') throw new Error('Action must be get or set.')
      if (action === 'get' && [provider, model, reasoningEffort].some(value => value !== undefined)) {
        throw new Error('Provide model settings only for action=set.')
      }
      const selected = action === 'set' ? {
        provider: idOf(provider, 'provider'), model: idOf(model, 'model'),
        ...(reasoningEffort === undefined ? {} : { reasoningEffort: idOf(reasoningEffort, 'reasoning effort') }),
      } : null
      const access = await accessFor(exec, signal)
      const sessionId = args.sessionId === undefined ? access.caller.id : exactId(args.sessionId)
      const resource = { kind: 'session', id: sessionId }
      const settings = { request: { sessionId } }
      const request = { request: { sessionId, ...selected } }
      const readAccess = () => access.require('session/projections', resource, settings)
      const writeAccess = () => access.require('session/selectModel', resource, request)
      readAccess()
      if (selected) writeAccess()
      const header = await readSessionHeader(sessionId, signal)
      function attached() {
        access.check()
        const session = ctx.sessions.get(sessionId)
        if (session && !sameSessionHeader(header, session.header)) throw new Error('The target conversation changed. Check its Session ID.')
        const agent = ctx.agents.get(sessionId)
        return agent?.session === session ? agent : undefined
      }
      async function readSelection() {
        readAccess()
        const observation = await ctx.sessionQuery.observeSession(sessionId, { signal, projectionMode: 'all' })
        try {
          readAccess()
          if (!sameSessionHeader(header, observation.header)) throw new Error('The target conversation changed while reading its model.')
          const agent = attached()
          const projection = observation.projections?.values.modelSelection
          if (!projection) throw new Error('Recorded model settings are unavailable for this conversation.')
          let next = choiceOf(projection.next)
          let source = next ? 'recorded' : 'unknown'
          // Without a recorded choice, even a live Agent can read the deployment default.
          if (!next && access.allows('models/catalog', undefined, {})) {
            next = choiceOf(agent ? agent.model.current() : ctx.get('agentDefaultModel')?.currentSelection())
            if (next) source = agent ? 'live' : 'host-default'
          }
          return { sessionId, loaded: !!agent, next, lastUsed: choiceOf(projection.lastUsed), source }
        } finally {
          observation[Symbol.dispose]()
        }
      }
      if (!selected) return readSelection()
      await validateChoice(ctx.llm, selected, signal)
      writeAccess()
      const resolved = await ctx.sessionController.resolveAgent(sessionId)
      if (resolved.error) throw resolved.error
      const snapshot = await readSelection()
      const agent = attached()
      if (!agent || agent !== resolved.agent) throw new Error('The target conversation changed. No model was changed.')
      writeAccess()
      // DSH’s GUI setter also saves a global default. Update only this Agent.
      agent.model.select(selected)
      const next = choiceOf(agent.model.current())
      if (!sameChoice(next, choiceOf(selected))) throw new Error('Could not verify the new model selection. Read it before retrying.')
      return { ...snapshot, next, source: 'recorded' }
    },
  }
}
