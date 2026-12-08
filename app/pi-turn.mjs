import { pathToFileURL } from 'node:url'

const { runAgentLoop } = await import(pathToFileURL(process.env.WLS_PI_CORE).href)

let reported = false

// DSH owns the durable transcript and SSE frames. Pi receives the settled
// assistant message and dispatches its tools. Only DSH's captured tool registry
// may execute them, including its workspace, approval and batching policies.
export async function runPiTurn(agent, phase, turn, signal, Recovery) {
  if (!reported) { console.error('[WiseLink] Pi loop active'); reported = true }
  let decision, reason, stop = false, batch, calls, recovery, unsubscribe
  const tools = []
  const closeStep = () => {
    if (!unsubscribe) return
    unsubscribe()
    unsubscribe = undefined
    agent.session.append('step/end', {turn, step:phase.step})
  }

  async function prepare() {
    signal.throwIfAborted()
    const step = phase.step + 1
    decision = await agent.preStep(phase.step ? 'next-step' : 'next-turn', {turn, step})
    if (decision.kind === 'reject' || (!decision.messages.length && (reason || !phase.step))) {
      stop = decision.kind === 'reject' || !phase.step
      if (stop) reason = {kind:decision.kind === 'reject' ? 'blocked' : 'completed'}
      return false
    }
    agent.session.append('step/start', {turn, step})
    phase.step = step
    recovery = new Recovery()
    unsubscribe = agent.ctx.on('session/event', (session, event) => {
      if (session === agent.session) recovery.observe(event)
    })
    batch = undefined
    calls = []
    return true
  }

  async function executeBatch() {
    try {
      const result = await agent.loopCtx.tools.execute({
        calls, signal, agent, log:{turn, step:phase.step}, toolStep:decision.toolStep,
        maxParallelToolCalls:agent.loopCtx.agentLoop.config.maxParallelToolCalls.get(),
      })
      enqueue(result.additionalContexts)
      return result
    } catch (error) {
      if (error.partial) enqueue(error.partial.additionalContexts)
      throw error
    }
  }
  function enqueue(messages) {
    for (const message of messages) agent.inbox.splice('next-step', agent.inbox.nextStep.length, 0, [message])
  }

  async function infer() {
    const {message, finish} = await agent.step(decision)
    calls = finish.kind === 'max-tokens' ? [] : message.content.filter(block => block.type === 'tool-call')
    const content = message.content.filter(block => block.type === 'text')
    tools.length = 0
    for (const call of calls) {
      // Preserve the provider's raw arguments through the DSH validation pipeline.
      let args
      try { args = JSON.parse(call.arguments) } catch { args = call.arguments }
      content.push({type:'toolCall', id:call.id, name:call.name, arguments:args})
      if (tools.some(tool => tool.name === call.name)) continue
      tools.push({
        name:call.name, description:'', parameters:{},
        async execute(id) {
          batch ??= executeBatch()
          const entry = (await batch).results.find(entry => entry.callId === id)
          if (!entry) throw Error('DSH 未返回工具结果')
          return {content:entry.result.content, isError:entry.result.isError}
        },
      })
    }
    if (finish.kind === 'max-tokens') reason = {kind:'max-tokens'}
    const settled = {
      role:'assistant', content, model:decision.selection.model, provider:decision.selection.provider,
      timestamp:Date.now(), stopReason:calls.length ? 'toolUse' : finish.kind === 'max-tokens' ? 'length' : 'stop',
    }
    // The installed model adapter has already published each original frame to the UI.
    return {async *[Symbol.asyncIterator]() { yield {type:'done', message:settled} }, result:() => settled}
  }

  async function finishTurn() {
    signal.throwIfAborted()
    if (calls.length && !batch) throw Error('Pi 未派发工具请求')
    const naturalToolContinuation = calls.length > 0 && !(await batch).concluded
    const concluded = !naturalToolContinuation
    if (reason?.kind !== 'max-tokens') reason = concluded ? {kind:'completed'} : null
    closeStep()
    if (reason && !agent.inbox.nextStep.length) {
      await agent.dispatch.serial('agent/turn-stopping', {turn, signal})
      signal.throwIfAborted()
    }
    if (reason && !agent.inbox.nextStep.length) return {action:'end'}
    if (!await prepare()) return {action:'end'}
    // Pi naturally iterates after a tool batch. Request an extra step only
    // when DSH has queued steering after what would otherwise be a final reply.
    if (!naturalToolContinuation) return {action:'continue'}
  }

  try {
    if (await prepare()) {
      await runAgentLoop([], {messages:[], tools}, {
        model:{id:decision.selection.model, provider:decision.selection.provider},
        // infer() reads the authoritative DSH projection on every request,
        // including old sessions and any compaction committed between steps.
        convertToLlm:() => [], finishTurn,
      }, () => {}, signal, infer)
    }
    return {reason, stop}
  } catch (error) {
    if (unsubscribe) {
      for (const event of recovery.results()) {
        agent.session.append('tool/result', event.data, {surfaceOp:'append', sourceEventSeqs:event.sourceEventSeqs})
      }
    }
    throw error
  } finally { closeStep() }
}
