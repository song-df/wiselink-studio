// Usage: node tests/pi-integration.mjs ABSOLUTE_DSH_CLI ABSOLUTE_PI_CORE
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { openGateway } from '../app/gateway.cjs'
import { withHost } from '../tools/pi-sdk-host.mjs'

const [cli, piCore] = process.argv.slice(2)
assert.ok(cli && piCore, 'Supply installed DSH CLI and Pi core paths')
const dir = await mkdtemp(join(tmpdir(),'wls-pi-test-'))
const cwd = join(dir, 'project')
await mkdir(cwd)
const model = 'claude/haiku-test'
const session = randomUUID()
const decisions = ['rejected','allowed-once']
let requests = 0
const history = []
const gateway = await openGateway(async () => 'local-test', [model], async (url, options) => {
  if (url.endsWith('/models')) return Response.json({data:[{id:model}]})
  const payload = JSON.parse(options.body)
  assert.equal(payload.model, model)
  history.push(payload.messages)
  const i = requests++
  const useTool = i === 1 || i === 3
  const reply = useTool ? {tool_calls:[{index:0, id:'call-' + i, type:'function', function:{
    name:'plugin_manager', arguments:JSON.stringify({action:'list_version_exemptions'})}}]} : {content:'answer-' + i}
  const frames = [{delta:{role:'assistant', ...reply}, finish_reason:null}, {delta:{}, finish_reason:useTool?'tool_calls':'stop'}]
    .map(choice => 'data: ' + JSON.stringify({id:'chat-' + i, model, object:'chat.completion.chunk',
      created:Math.floor(Date.now()/1000), choices:[{index:0,...choice}]}) + '\n\n').join('')
  return new Response(frames + 'data: [DONE]\n\n', {headers:{'content-type':'text/event-stream'}})
})
const options = {node:process.execPath, cli, piCore, dir, cwd, gateway, model}
try {
  await withHost(options, async host => { await host.prompt(session, 'first-turn-marker') })
  await withHost({...options, approve:params => {
    assert.equal(params.toolName, 'plugin_manager')
    assert.ok(decisions.length)
    return decisions.shift()
  }}, async host => {
    await host.resume(session)
    for (const [text, rejected] of [['reject-tool',true],['allow-tool',false]]) {
      const events = await host.prompt(session, text)
      const calls = events.filter(e => e.type === 'tool/call')
      const results = events.filter(e => e.type === 'tool/result')
      assert.equal(calls.length, 1)
      assert.equal(results.length, 1)
      assert.equal(Boolean(results[0].data.message.isError), rejected)
      assert.equal(results[0].data.message.source.callId, calls[0].data.callId)
    }
  })
  await withHost(options, async host => {
    await host.resume(session)
    await host.prompt(session, 'resume-after-restart')
  })
  assert.deepEqual(decisions, [])
  assert.equal(requests, 6)
  for (const marker of ['first-turn-marker','reject-tool','allow-tool','answer-4']) {
    assert.ok(JSON.stringify(history.at(-1)).includes(marker))
  }
  console.log('PASS Pi cold resume, multi-turn history, denied and approved tool, paired tool results.')
} finally { gateway.close(); await rm(dir,{recursive:true,force:true}) }
