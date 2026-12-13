import { createSessionEditTools } from './session-edit.js'
import { createSessionModelTool } from './session-model.js'
import { createSessionReadTools } from './session-observe.js'
import { createSessionSendTool } from './session-send.js'
import { createToolGuards } from './tool-support.js'
import { createWorkspaceTools } from './workspace-tools.js'

export const inject = [
  'tools', 'agents', 'sessions', 'sessionController', 'sessionQuery', 'sessionData', 'sessionPersistence',
  'workspaceController', 'workspaceRegistry', 'agentPresets', 'sandboxPolicy', 'llm',
]

export function apply(ctx) {
  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort(), 'session tools lifetime')

  const guards = createToolGuards(ctx)
  for (const definition of [
    ...createSessionReadTools(ctx, guards),
    createSessionSendTool(ctx, guards),
    ...createWorkspaceTools(ctx, guards),
    ...createSessionEditTools(ctx, guards),
    createSessionModelTool(ctx, guards),
  ]) {
    ctx.effect(() => ctx.tools.register({
      ...definition,
      execute: (args, exec) => definition.execute(args, exec, AbortSignal.any([exec.signal, lifetime.signal])),
    }), definition.name)
  }
}
