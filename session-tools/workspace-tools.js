import { lstat, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, parse } from 'node:path'
import { migrateSession } from './session-migrate.js'
import { checkArgs, displayTitle, exactId, integer, object, output, string } from './tool-support.js'

const workspaceFields = { workspaceId: string, title: string, path: string }

function workspaceInfo({ id, title, path }) {
  return { workspaceId: id, title, path }
}

async function resolveDirectory(path, allowCreate) {
  const canonical = await realpath(path).catch(error => {
    if (allowCreate && error.code === 'ENOENT') return null
    throw new Error('The workspace directory could not be resolved.', { cause: error })
  })
  if (canonical !== null) {
    const info = await stat(canonical)
    if (!info.isDirectory()) throw new Error('The workspace path is not a directory.')
    return { path: canonical, parent: null, dev: info.dev, ino: info.ino }
  }

  const { dir, base } = parse(path)
  if (!base || base === '.' || base === '..' || /[\p{Cc}\u2028\u2029]/u.test(path)) {
    throw new Error('Provide a new directory name under an existing parent directory.')
  }
  const parent = await realpath(dir).catch(error => {
    throw new Error('The parent directory must already exist. Parent directories are not created automatically.', { cause: error })
  })
  const info = await stat(parent)
  if (!info.isDirectory()) throw new Error('The workspace parent is not a directory.')
  const target = join(parent, base)
  const occupied = await lstat(target).catch(error => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (occupied) throw new Error('The proposed path already has an entry or a dangling symbolic link. Nothing was replaced.')
  return { path: target, parent, dev: info.dev, ino: info.ino }
}

function directoryUnchanged(before, after) {
  return before.path === after.path && before.parent === after.parent && before.dev === after.dev && before.ino === after.ino
}

function mkdirExecutor(ctx) {
  const shell = ctx.get('shell')
  if (process.platform === 'win32' || !['read-only', 'workspace-write', 'danger-full-access'].includes(shell?.sandboxMode)) {
    throw new Error('Directory creation requires a supported DSH sandboxed shell. You can still register an existing directory.')
  }
  return shell
}

async function createDirectory(ctx, shell, caller, directory, signal) {
  const sandboxPolicy = ctx.sandboxPolicy.resolve({ session: caller.session })
  const spec = shell.resolve({
    // The directory path is an argument, never part of the shell source.
    command: 'command -p mkdir -- "${HARNESS_WORKSPACE_CREATE_PATH:?}"',
    env: { HARNESS_WORKSPACE_CREATE_PATH: directory.path },
    workdir: directory.parent,
    timeoutMs: 10_000,
    sandboxPolicy,
    signal,
  })
  const result = await (await shell.execute(spec)).result()
  if (result.sandbox?.denied) {
    throw new Error('[sandbox: file access denied under ' + sandboxPolicy.mode + ' mode] The workspace was not registered.')
  }
  signal.throwIfAborted()
  if (result.exitCode !== 0 || result.timedOut || result.aborted || result.sandbox?.mode !== sandboxPolicy.mode) {
    throw new Error('Could not verify directory creation at ' + JSON.stringify(directory.path) + '. Check the path before trying again; no workspace was registered.')
  }
}

export function createWorkspaceTools(ctx, { accessFor, readSessionHeader }) {
  return [
    {
      name: 'workspace_list',
      description: 'List registered DSH workspaces in sidebar order. Returns only their names, Workspace IDs, and directory paths; does not read project files or conversations.',
      parameters: object({}),
      output: output({ items: { type: 'array', items: object(workspaceFields) } }),
      async execute(args, exec, signal) {
        checkArgs(args, [])
        const access = await accessFor(exec, signal)
        access.require('workspace/follow', undefined, {})
        const items = ctx.workspaceRegistry.list()
          .filter(workspace => access.allows('workspace/follow', { kind: 'workspace', id: workspace.id }))
          .map(workspaceInfo)
        return { items }
      },
    },
    {
      name: 'workspace_create',
      description: 'Register a directory as a DSH workspace. With createDirectory=true, create one missing directory under its existing parent using the caller’s DSH file sandbox. Never initializes Git or overwrites files.',
      parameters: object({
        path: { ...string, description: 'Absolute workspace directory path.' },
        title: { ...string, description: 'Optional display name, at most 120 characters on one line. Defaults to the directory name; does not rename an existing workspace.' },
        createDirectory: { type: 'boolean', description: 'Default false: only register an existing directory. True also creates the requested directory if it does not exist.' },
      }, ['path']),
      output: output(workspaceFields),
      async execute(args, exec, signal) {
        checkArgs(args, ['path', 'title', 'createDirectory'])
        const { path, title, createDirectory: allowCreate = false } = args
        if (typeof allowCreate !== 'boolean') throw new Error('createDirectory must be a boolean.')
        if (typeof path !== 'string' || path.length > 4096 || path.includes('\0') || !isAbsolute(path)
          || (process.platform === 'win32' && /^[\\/]$/.test(parse(path).root))) {
          throw new Error(allowCreate ? 'Provide an absolute path for the workspace directory.' : 'Provide an absolute path to an existing directory.')
        }
        const name = displayTitle(title)
        const access = await accessFor(exec, signal)
        const requireCreate = path => access.require('workspace/create', undefined, { request: { path } })
        requireCreate(path)
        const directory = await resolveDirectory(path, allowCreate)
        const registry = ctx.workspaceRegistry
        const existing = registry.list().find(workspace => workspace.path === directory.path)
        const needsDirectory = directory.parent !== null
        if (!needsDirectory && existing) {
          requireCreate(directory.path)
          return workspaceInfo(existing)
        }
        if (needsDirectory) access.requireLocal('directory creation through workspace_create')
        if (name !== undefined) access.requireLocal('registration with a custom workspace title')
        const latest = await resolveDirectory(path, allowCreate)
        if (!directoryUnchanged(directory, latest)) throw new Error('The directory changed during validation. No workspace was registered.')
        requireCreate(latest.path)
        if (needsDirectory) await createDirectory(ctx, mkdirExecutor(ctx), access.caller, latest, signal)
        try {
          if (needsDirectory && (!(await lstat(latest.path)).isDirectory() || await realpath(latest.path) !== latest.path)) {
            throw new Error('The newly created path no longer points to the intended directory.')
          }
          requireCreate(latest.path)
          const workspace = name === undefined
            ? (await ctx.workspaceController.create({ path: latest.path })).workspace
            : workspaceInfo(await registry.create(latest.path, name))
          if (workspace.path !== latest.path) throw new Error('The registered path does not match the intended directory.')
          return { workspaceId: workspace.workspaceId, title: workspace.title, path: workspace.path }
        } catch (error) {
          if (!needsDirectory) throw error
          throw new Error('Directory ' + JSON.stringify(latest.path) + ' was created, but workspace registration could not be verified. The directory was left in place.', { cause: error })
        }
      },
    },
    {
      name: 'workspace_delete',
      description: 'Remove one DSH workspace registration by exact ID. Removes only the grouping, not its directory, project files, or conversation history.',
      parameters: object({
        workspaceId: { ...string, description: 'Exact Workspace ID from workspace_list; not a Session ID, title, or path.' },
      }),
      output: output({ ...workspaceFields, deleted: { type: 'boolean', const: true } }),
      async execute(args, exec, signal) {
        checkArgs(args, ['workspaceId'])
        const { workspaceId } = args
        if (typeof workspaceId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(workspaceId)) {
          throw new Error('Use the exact Workspace ID from workspace_list, not the title or path.')
        }
        const access = await accessFor(exec, signal)
        const resource = { kind: 'workspace', id: workspaceId }
        access.require('workspace/delete', resource, { request: { workspaceId } })
        access.require('workspace/follow', resource)
        const registry = ctx.workspaceRegistry
        const workspace = registry.get(workspaceId)
        if (!workspace) throw new Error('Workspace not found. Check workspace_list for the exact Workspace ID.')
        const target = workspaceInfo(workspace)
        // Use the same registration-only operation as the sidebar; never archive sessions or touch the filesystem.
        const result = await ctx.workspaceController.delete({ workspaceId })
        if (result?.deleted !== true || registry.get(workspaceId) !== undefined) {
          throw new Error('Could not verify workspace removal. Check workspace_list before retrying.')
        }
        return { ...target, deleted: true }
      },
    },
    {
      name: 'session_migrate',
      description: 'Copy completed chat text and attachment references from a conversation by exact Session ID to any registered workspace. Creates a new Session ID and leaves the original unchanged, even when copying into its workspace.',
      parameters: object({
        targetWorkspace: { ...string, description: 'Existing target workspace: exact name, ID, or absolute directory.' },
        sessionId: { ...string, description: 'Exact source Session ID. Omit to copy the current conversation.' },
      }, ['targetWorkspace']),
      output: output({ sourceSessionId: string, sessionId: string, workspaceId: string, workspaceTitle: string, title: string, copiedExchanges: integer }),
      async execute(args, exec, signal) {
        checkArgs(args, ['sessionId', 'targetWorkspace'])
        const access = await accessFor(exec, signal)
        // DSH has no delegated endpoint that copies a transcript to another workspace.
        access.requireLocal('conversation migration')
        const sourceSessionId = args.sessionId === undefined ? access.caller.id : exactId(args.sessionId)
        const header = await readSessionHeader(sourceSessionId, signal)
        return migrateSession(ctx, { header, targetWorkspace: args.targetWorkspace, signal, check: access.check })
      },
    },
  ]
}
