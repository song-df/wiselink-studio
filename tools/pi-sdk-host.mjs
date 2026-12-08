// Run acceptance checks against a real, isolated DSH host using its SDK protocol.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { profile } from '../app/gateway.cjs'

export async function withHost({node, cli, piCore, dir, cwd, model, gateway, approve}, run) {
  const runtime = createRequire(cli)
  const { JsonRpcLineTransport } = await import(pathToFileURL(runtime.resolve('@deepseek-ai/dsh-sdk-protocol')))
  const patch = join(dir, 'route.json')
  await writeFile(patch, JSON.stringify(profile(gateway.baseURL, [model])), {mode:0o600})
  if (!piCore) throw Error('Pi core path required')
  const args = ['--import', new URL('../app/pi-register.mjs', import.meta.url).href]
  const child = spawn(node, [...args, cli, 'sdk', '--patch', patch], {
    cwd, stdio:['pipe','pipe','pipe'], env:{...process.env, DSH_HOME:dir,
      DSH_PERMISSION_MODE:'workspace-write', WLS_PI_CORE:piCore, WLS_SESSION_TOKEN:gateway.token},
  })
  const ended = once(child,'exit')
  let diagnostic = ''
  child.stderr.on('data', data => { diagnostic = (diagnostic + data).slice(-8000) })
  const rpc = new JsonRpcLineTransport(child.stdout, child.stdin)
  const events = []
  rpc.onNotification((method, params) => { if (method === 'session.event') events.push(params.event) })
  rpc.onRequest(async (method, params) => {
    if (method !== 'approval/request') throw Error('Unexpected SDK request')
    return {outcome:approve ? await approve(params) : 'rejected'}
  })
  rpc.start()
  const request = (method, params) => rpc.request(method, params, AbortSignal.timeout(120000))
  try {
    await request('initialize', {cwd, provider:'wiselink', model, approvalRequests:true, maxTokens:1024})
    await run({
      resume:sessionId => request('session/resume', {sessionId}),
      async prompt(sessionId, text) {
        events.length = 0
        await request('session/prompt', {sessionId, contentBlocks:[{type:'text',text}], timeZone:'Asia/Shanghai'})
        await request('session/wait', {sessionId})
        const end = events.findLast(event => event.type === 'turn/end')
        if (end?.data.reason.kind !== 'completed') throw Error('Turn failed: ' + JSON.stringify(end?.data.reason))
        return [...events]
      },
    })
    if (!diagnostic.includes('[WiseLink] Pi loop active')) throw Error('Unexpected loop activation')
    await request('shutdown', {})
  } catch (error) {
    if (diagnostic.includes('Error')) console.error(diagnostic.replace(/(token=)[^\s]+/gi,'$1[redacted]').slice(-1500))
    throw error
  } finally {
    rpc.close()
    child.stdin.end()
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await ended
  }
}
