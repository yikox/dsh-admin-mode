import { checkArgs, displayTitle, exactId, nullable, object, output, resolveWorkspace, string } from './tool-support.js'

async function createBlankSession(ctx, access, { targetWorkspace, title, agentPreset }, signal) {
  const name = displayTitle(title)
  const registry = ctx.workspaceRegistry
  if (targetWorkspace === undefined) {
    const { session } = access.caller
    // The administrator picker moves the active root, not the immutable project in the header.
    targetWorkspace = ctx.agentPresets.presetForSession(session) === 'admin'
      ? ctx.sandboxPolicy.resolve({ session }).workspaceRoot : session.header.cwd
  }
  const workspace = await resolveWorkspace(registry, targetWorkspace,
    candidate => access.allows('workspace/follow', { kind: 'workspace', id: candidate.id }))
  const { id: workspaceId, title: workspaceTitle } = workspace
  if (agentPreset !== undefined && (typeof agentPreset !== 'string' || !agentPreset || agentPreset.length > 256
    || agentPreset.trim() !== agentPreset || /[\p{Cc}\u2028\u2029]/u.test(agentPreset))) {
    throw new Error('Specify an exact Agent preset ID or omit it to use the DSH default.')
  }
  const request = { workspaceId, ...(agentPreset === undefined ? {} : { agentPreset }) }
  access.require('session/create', { kind: 'workspace', id: workspaceId }, { request })
  const created = await ctx.sessionController.create(request)
  const sessionId = exactId(created?.sessionId)
  let acceptedTitle = null
  try {
    signal.throwIfAborted()
    if (registry.get(workspaceId) !== workspace || !workspace.sessionIds.includes(sessionId)) {
      throw new Error('DSH did not report the new session in the requested workspace.')
    }
    if (name !== undefined) {
      const request = { sessionId, title: name }
      access.require('session/rename', { kind: 'session', id: sessionId }, { request })
      acceptedTitle = (await ctx.sessionController.rename(request)).title
    }
  } catch (error) {
    throw new Error('Session ' + sessionId + ' was created but membership or title could not be verified. Check that ID before retrying.', { cause: error })
  }
  return { sessionId, workspaceId, workspaceTitle, title: acceptedTitle, agentPreset: created.agentPreset ?? agentPreset ?? ctx.agentPresets.defaultId }
}

export function createSessionEditTools(ctx, { accessFor }) {
  return [
    {
      name: 'session_rename',
      description: 'Rename a DSH conversation by exact Session ID, regardless of its workspace. Omit the ID to rename the current conversation.',
      parameters: object({
        title: { ...string, description: 'New nonblank title. Returns the title accepted by DSH.' },
        sessionId: { ...string, description: 'Exact Session ID. Omit to rename the current conversation.' },
      }, ['title']),
      output: output({ sessionId: string, title: string }),
      async execute(args, exec, signal) {
        checkArgs(args, ['title', 'sessionId'])
        if (typeof args.title !== 'string' || !args.title.trim()) throw new Error('Enter a nonblank session title.')
        const access = await accessFor(exec, signal)
        const sessionId = args.sessionId === undefined ? access.caller.id : exactId(args.sessionId)
        const request = { sessionId, title: args.title.trim() }
        access.require('session/rename', { kind: 'session', id: sessionId }, { request })
        const accepted = await ctx.sessionController.rename(request)
        return { sessionId, title: accepted.title }
      },
    },
    {
      name: 'session_archive',
      description: 'Archive a DSH conversation by exact Session ID across workspaces. Preserves history and does not force work to stop. DSH may remove a clean Git worktree outside the sandbox, even in read-only mode.',
      parameters: object({
        sessionId: { ...string, description: 'Exact Session ID of the conversation to archive.' },
      }),
      output: output({ sessionId: string, archived: { type: 'boolean', const: true } }),
      async execute(args, exec, signal) {
        checkArgs(args, ['sessionId'])
        const sessionId = exactId(args.sessionId)
        const access = await accessFor(exec, signal)
        const request = { sessionId }
        access.require('workspace/archiveSession', { kind: 'session', id: sessionId }, { request })
        const result = await ctx.workspaceController.archiveSession(request)
        if (!result.archivedSessionIds.includes(sessionId)) {
          throw new Error('The session is no longer in the archive after the request. Check its status before retrying.')
        }
        return { sessionId, archived: true }
      },
    },
    {
      name: 'session_create',
      description: 'Create one new empty ordinary conversation in the current or a specified registered workspace. Uses the workspace path and DSH’s new-session permissions. Does not send a message, copy history, or change model defaults.',
      parameters: object({
        targetWorkspace: { ...string, description: 'Exact name, ID, or absolute directory of an existing workspace. Omit for the current workspace.' },
        title: { ...string, description: 'Optional initial title, at most 120 characters on one line.' },
        agentPreset: { ...string, description: 'Optional exact Agent preset ID. Omit to use the DSH default preset.' },
      }, []),
      output: output({ sessionId: string, workspaceId: string, workspaceTitle: string, title: nullable(string), agentPreset: string }),
      async execute(args, exec, signal) {
        checkArgs(args, ['targetWorkspace', 'title', 'agentPreset'])
        return createBlankSession(ctx, await accessFor(exec, signal), args, signal)
      },
    },
  ]
}
