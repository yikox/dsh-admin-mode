// Native function calling needs an object at the root, not CUA's top-level
// oneOf. Keep the provider's strict per-operation parsing and image renderer.
function nativeTool(tool) {
  const methods = tool.parameters.oneOf.map(op => op.properties.method.const)
    .filter(method => method !== 'sendKeyEvent') // Held keys need a run_code lifetime.
  return {
    ...tool,
    parameters: {
      type: 'object', required: ['method', 'params'], additionalProperties: false,
      properties: {
        method: { type: 'string', enum: methods },
        params: {
          type: 'object', additionalProperties: true,
          description: `Use {} for getCapabilities/listApps, {query} for findApps, {selector} for getApp (name or bundle ID). All other methods need appHandle. Window calls require windowId.
getState: optional windowId, includeMenus, details, maxElements, maxDepth. AX element calls: snapshotId and elementId. performAction adds action and optional argument; setValue adds value. pressKey: key and optional modifiers array. typeText/paste/selectText: text.
click/mouseMove: element or x,y. click options: mouseButton, clickCount, modifiers, holdMs. scroll: x,y,deltaLinesX,deltaLinesY (−10 to 10). drag: fromX,fromY,toX,toY.`,
        },
      },
    },
    async execute(args, execution) {
      if (!methods.includes(args.method)) throw new Error('Unsupported native Computer Use operation')
      const result = await tool.execute(args, execution)
      return args.method === 'getCapabilities'
        ? { ...result, methods: result.methods.filter(method => methods.includes(method)) }
        : result
    },
  }
}

const guidance = `Call cua directly. Start with getCapabilities; check permissions, methods and sessionLocked. If locked, stop and ask the user to unlock; if unknown, verify before acting. getApp requests consent. Never bypass denial or revocation; wait for explicit user permission to ask again.
Use listWindows and getState before input. Use only current AX IDs; prefer invoke or an advertised action. For pointer input use an explicit window and fresh observation. Pixels refer to the latest screenshot, not macOS points; relative:true uses integer thousandths (0–999). Only request mouseMove with useSystemPointer:true when essential; respect refusals or dismissal. Explain any required foreground activation before activate, then observe again. Send keys to the app. Dispatch is not confirmation: verify with fresh state and never replay uncertain input blindly.`

// The macOS provider publishes into this private Cordis realm, never into the
// Host registry. cuaAccess becomes available only after that provider starts.
export function installComputerUse(ctx, target) {
  let tool, prompt
  const receiver = {
    register(definition) { tool = definition },
    getSectionOrder(name) { return ctx.root.get('systemPrompt').getSectionOrder(name) },
    section(section) { prompt = section },
  }
  ctx.provide('tools', receiver)
  ctx.provide('systemPrompt', receiver)
  ctx.inject(['computerUse', 'cuaAccess'], host => {
    if (host.computerUse.providerName !== 'dsh-cua' || tool?.name !== 'cua' || prompt?.name !== 'computer-use:dsh-cua') return
    const ptc = { tool, prompt }
    tool = prompt = undefined
    const admin = { tool: nativeTool(ptc.tool), prompt: { ...ptc.prompt, text: guidance } }
    const active = new Map()
    function sync(agent) {
      const preset = host.agentPresets.composedPreset(agent.ctx)
      const selected = preset === 'ptc' ? ptc : preset === target.agentPreset && agent.id === target.sessionId ? admin : undefined
      const previous = active.get(agent)
      if (previous?.selected === selected) return
      previous?.dispose()
      if (!selected) return
      const dispose = agent.ctx.effect(function* () {
        yield agent.ctx.tools.register(selected.tool)
        yield agent.ctx.systemPrompt.section(selected.prompt)
        yield () => active.delete(agent)
      }, 'administrator computer use')
      active.set(agent, { selected, dispose })
    }
    host.effect(() => () => { for (const entry of active.values()) entry.dispose() }, 'computer use scopes')
    host.on('agent/created', ({ agent }) => sync(agent))
    host.on('agent-preset/selected', id => {
      const agent = host.agents.get(id)
      if (agent) sync(agent)
    })
    for (const agent of host.agents.list()) sync(agent)
  })
}
