const { test } = require('node:test')
const assert = require('node:assert/strict')
const { alias, candidates, modelCatalog, openGateway, profile } = require('../app/gateway.cjs')

test('prefer chat models over embedding and reranking IDs', () => {
  assert.deepEqual(candidates({data:['embedding-1','other','deepseek-chat','rerank','deepseek-chat'].map(id=>({id}))}),['deepseek-chat','other'])
})
test('the profile exposes exactly the account chat catalog and discovery makes no inference calls', async () => {
  let requests = 0
  const models = await modelCatalog(async () => 'TEST_ONLY', async (url, options) => {
    requests++
    assert.equal(url, 'https://api.wiselink.cc/v1/models')
    assert.equal(options.body, undefined)
    assert.equal(options.headers.authorization,'Bearer TEST_ONLY')
    return Response.json({data:[alias,'claude/fable-5','claude/haiku-5.5','claude/fable-5','embedding'].map(id => ({id}))})
  })
  assert.equal(requests, 1)
  assert.deepEqual(models, ['claude/fable-5','claude/haiku-5.5'])
  const config = profile('http://127.0.0.1:1/v1', models)
  assert.equal(config.some(row => row.id === 'llm-pi-ai'), false)
  const managed = config[0].insert[0]
  assert.equal(managed.name, '@deepseek-ai/dsh-llm-pi-ai/provider')
  assert.equal(managed.config.provider, 'wiselink')
  assert.equal(managed.config.baseURL, 'http://127.0.0.1:1/v1')
  assert.deepEqual(managed.config.models.map(m => m.id), [alias,...models])
  assert.deepEqual(config[1].config, {provider:'wiselink', model:alias})
  assert.deepEqual(config.find(plugin => plugin.id === 'session-title-llm'), {id:'session-title-llm', disabled:true})
})
test('empty and unauthorized account catalogs never supply model names', async () => {
  assert.deepEqual(await modelCatalog(async () => 'test',async()=>Response.json({data:[]})), [])
  await assert.rejects(modelCatalog(async () => 'test',async()=>new Response(null,{status:401})), /401/)
})
test('relay preserves SSE tool-call chunks and request data, substitutes only model and authorization', async t => {
  const frame = 'data: {"choices":[{"delta":{"tool_calls":[{"index":0}]}}]}\n\ndata: [DONE]\n\n'
  const relay = await openGateway(async () => 'TEST_ONLY','actual',async (url,opts) => {
    assert.equal(url,'https://api.wiselink.cc/v1/chat/completions')
    assert.equal(opts.headers.authorization,'Bearer TEST_ONLY')
    assert.deepEqual(JSON.parse(opts.body),{model:'actual',stream:true,messages:[],tools:[]})
    return new Response(frame,{headers:{'content-type':'text/event-stream'}})
  })
  t.after(()=>relay.close())
  const body = JSON.stringify({model:alias,stream:true,messages:[],tools:[]})
  const headers = { authorization:'Bearer '+relay.token }
  const send = (h,b=body) => fetch(relay.baseURL+'/chat/completions',{method:'POST',headers:h,body:b})
  assert.equal((await send({})).status,403)
  assert.equal((await send({...headers,origin:'https://example.test'})).status,403)
  assert.equal((await send(headers,'{}')).status,400)
  assert.equal((await send(headers,'{')).status,400)
  const res = await send(headers)
  assert.equal(res.headers.get('content-type'),'text/event-stream'); assert.equal(await res.text(),frame)
  assert.equal((await fetch(relay.baseURL+'/unknown',{headers})).status,404)
  assert.equal(JSON.stringify(profile(relay.baseURL)).includes('TEST_ONLY'),false)
  assert.equal(profile(relay.baseURL)[1].config.model,alias)
})
test('quota errors preserve status and hide upstream error bodies', async t => {
  const relay=await openGateway(async () => 'test','model',async()=>new Response('private diagnostic',{status:429}))
  t.after(()=>relay.close())
  const res=await fetch(relay.baseURL+'/chat/completions',{method:'POST',headers:{authorization:'Bearer '+relay.token},body:JSON.stringify({model:alias,messages:[]})})
  assert.equal(res.status,429); assert.doesNotMatch(await res.text(),/private diagnostic/)
})

function windowRejection() {
  return Response.json({error:{code:'insufficient_user_quota',message:'5 小时额度不足以覆盖本次请求的最高费用'}},{status:403})
}
const catalog = () => Response.json({data:['claude/fable-5','claude/haiku-5.5'].map(id=>({id}))})

function sendChat(relay, model, body = {}) {
  return fetch(relay.baseURL+'/chat/completions', {
    method:'POST', headers:{authorization:'Bearer '+relay.token},
    body:JSON.stringify({model,messages:[],...body})
  })
}

test('choosing a named model sends the original request only to that model, independently of automatic mode', async t => {
  const calls = []
  const ids = ['claude/fable-5','claude/haiku-5.5','claude/sonnet-5.5']
  const relay = await openGateway(async () => 'test', ids, async (url, opts) => {
    assert.equal(url, 'https://api.wiselink.cc/v1/chat/completions')
    const payload = JSON.parse(opts.body)
    calls.push(payload)
    return payload.model === ids[0] ? windowRejection() : Response.json({ok:true})
  })
  t.after(() => relay.close())
  const message = {messages:[{role:'user',content:'project'}], stream:true, tools:[]}
  assert.equal((await sendChat(relay, 'not-in-this-account')).status, 400)
  assert.equal(calls.length, 0)
  assert.equal((await sendChat(relay, ids[2], message)).status, 200)
  const refused = await sendChat(relay, ids[0], message)
  assert.equal(refused.status, 400)
  const messageText = await refused.text()
  assert.match(messageText, /本次请求超过单次处理预算/)
  assert.doesNotMatch(messageText, /insufficient_quota/)
  assert.equal((await sendChat(relay, alias, message)).status, 200)
  assert.deepEqual(calls, [ids[2],ids[0],ids[1]].map(model => ({model,...message})))
})

test('refreshing allowed models is authenticated, costs no inference and removes revoked choices', async t => {
  const calls = []
  let ids = ['claude/sonnet-5.5']
  const relay = await openGateway(async () => 'test', ['claude/fable-5'], async (url, opts) => {
    calls.push(new URL(url).pathname)
    assert.equal(opts.headers.authorization, 'Bearer test')
    if (url.endsWith('/models')) return Response.json({data:ids.map(id => ({id}))})
    return Response.json({model:JSON.parse(opts.body).model})
  })
  t.after(() => relay.close())
  const headers = {authorization:'Bearer '+relay.token}
  const list = h => fetch(relay.baseURL+'/models', {headers:h})
  assert.equal((await list({})).status, 403)
  assert.equal((await list({...headers, origin:'https://example.test'})).status, 403)
  assert.deepEqual(calls, [])
  assert.deepEqual((await (await list(headers)).json()).data.map(m => m.id), [alias,...ids])
  assert.equal((await sendChat(relay, 'claude/fable-5')).status, 400)
  assert.deepEqual(await (await sendChat(relay, alias)).json(), {model:ids[0]})
  ids = []
  assert.deepEqual((await (await list(headers)).json()).data, [])
  assert.equal((await sendChat(relay, alias)).status, 400)
  assert.deepEqual(calls, ['/v1/models','/v1/chat/completions','/v1/models'])
})

test('automatic conversation retries only a pre-dispatch refusal and keeps the affordable model', async t => {
  const seen=[]
  const payload={model:alias,messages:[{role:'user',content:'reply OK'}],stream:true}
  const relay=await openGateway(async()=>'test','claude/fable-5',async (url,opts)=>{
    if(url.endsWith('/models'))return catalog()
    const body=JSON.parse(opts.body);seen.push(body.model)
    assert.deepEqual({...body,model:alias},payload)
    return body.model==='claude/fable-5' ? windowRejection() : new Response('data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
  })
  t.after(()=>relay.close())
  for(let i=0;i<2;i++){
    const res=await fetch(relay.baseURL+'/chat/completions',{method:'POST',headers:{authorization:'Bearer '+relay.token},body:JSON.stringify(payload)})
    assert.equal(res.status,200);assert.match(await res.text(),/\[DONE\]/)
  }
  assert.deepEqual(seen,['claude/fable-5','claude/haiku-5.5','claude/haiku-5.5'])
})

test('exhausted catalog reports quota; other authorization or upstream failures are never replayed', async t => {
  const scenarios = [
    [windowRejection, 400, 2],
    [() => Response.json({error:{code:'claude_quota_exhausted'}},{status:429}), 429, 1],
    [() => new Response('hidden',{status:413}), 413, 1],
    [() => Response.json({error:{code:'insufficient_user_quota',message:'subscription quota insufficient'}},{status:403}), 429, 1],
    [() => Response.json({error:{code:'insufficient_user_quota',message:'Claude 官方报价尚未同步'}},{status:403}), 403, 1],
    [() => Response.json({error:{code:'forbidden'}},{status:403}), 403, 1],
    [() => new Response('',{status:502}), 502, 1]
  ]
  for (const [failure, status, expectedCalls] of scenarios) {
    let attempts=0
    const relay=await openGateway(async()=>'test','claude/fable-5',async url=>{
      if(url.endsWith('/models'))return catalog()
      attempts++;return failure()
    })
    t.after(()=>relay.close())
    const res=await fetch(relay.baseURL+'/chat/completions',{method:'POST',headers:{authorization:'Bearer '+relay.token},body:JSON.stringify({model:alias,messages:[]})})
    assert.equal(res.status,status)
    const text=await res.text()
    if(status===429)assert.match(text,/insufficient_quota/)
    if(status===400)assert.match(text,/本次请求超过单次处理预算/)
    if(status===413)assert.match(text,/本次请求内容超过服务的大小限制/)
    assert.equal(attempts,expectedCalls)
  }
})

test('long Studio sessions send excerpts of older reads without changing tool pairing or the active turn', async t => {
  const sent = []
  const model = 'claude/opus-5.5'
  const relay = await openGateway(async () => 'test', [model], async (_url, options) => {
    sent.push(JSON.parse(options.body))
    return Response.json({ok:true})
  })
  t.after(()=>relay.close())
  const oldText = 'path: docs/reference.md\n' + 'older evidence\n'.repeat(4200) + '\nlast line marker'
  const nonRepeatableOutput = 'job artifact\n'.repeat(5000)
  const currentText = 'fresh evidence\n'.repeat(5000)
  const toolCall = (id, name) => ({role:'assistant', content:null, tool_calls:[
    {id, type:'function', function:{name,arguments:'{"path":"docs/reference.md"}'}}
  ]})
  const reminder = {role:'user',content:[{type:'text',text:'<system-reminder>\nTime sampled for the next step\n</system-reminder>'}]}
  const history = [
    {role:'system', content:'Stable prefix.'},
    {role:'user',content:'Original decision and constraints.'},
    toolCall('old-read','read'),
    {role:'tool',tool_call_id:'old-read',content:oldText},
    toolCall('old-job','write'),
    {role:'tool',tool_call_id:'old-job',content:nonRepeatableOutput},
    {role:'assistant',content:'Preserve this conclusion.'},
    {role:'user',content:'Continue and verify this part.'},
  ]
  const active = [
    toolCall('current-read','read'),
    {role:'tool',tool_call_id:'current-read',content:currentText},
    reminder,
  ]
  assert.equal((await sendChat(relay,model,{messages:history})).status,200)
  assert.equal((await sendChat(relay,model,{messages:[...history,...active]})).status,200)
  assert.equal(sent[0].messages[3].tool_call_id,'old-read')
  assert.match(sent[0].messages[3].content,/path: docs\/reference\.md.*complete result is in Studio history.*last line marker/s)
  assert.ok(sent[0].messages[3].content.length<=3072)
  assert.equal(history[3].content,oldText)
  assert.equal(sent[0].messages[5].content,nonRepeatableOutput)
  assert.deepEqual(sent[0].messages.slice(6),history.slice(6))
  assert.deepEqual(sent[1].messages.slice(0,history.length),sent[0].messages)
  assert.deepEqual(sent[1].messages.slice(history.length),active)
})

test('short histories and unrecognized old tool results are dispatched as supplied', () => {
  const {projectHistory} = require('../app/history-context.cjs')
  const messages = [
    {role:'user',content:'Earlier task'},
    {role:'assistant',tool_calls:[{id:'read1',function:{name:'read'}}]},
    {role:'tool',tool_call_id:'read1',content:'small result'},
    {role:'tool',tool_call_id:'unknown',content:'unchanged\n'.repeat(6000)},
    {role:'user',content:'Current task'},
  ]
  assert.strictEqual(projectHistory(messages),messages)
})


test('a shared history budget favors recent read and shell results without rewriting decisions', () => {
  const {projectHistory} = require('../app/history-context.cjs')
  const user = {role:'user',content:'Earlier constraints and decisions'}
  const current = {role:'user',content:'Current task'}
  const conclusion = {role:'assistant',content:'A prior decision '.repeat(250)}
  const past = Array.from({length:12}, (_,index) => [
    {role:'assistant',tool_calls:[{id:String(index),function:{name:index%2 ? 'bash' : 'read', arguments:'{}'}}]},
    {role:'tool',tool_call_id:String(index),content:'beginning\n'+'中文 evidence\n'.repeat(560)+'\nending'},
  ]).flat()
  const ongoing = [
    {role:'assistant',tool_calls:[{id:'new',function:{name:'bash'}}]},
    {role:'tool',tool_call_id:'new',content:'Current evidence\n'.repeat(5000)},
    {role:'user',content:'<system-reminder>\nNew time sample\n</system-reminder>'},
  ]
  const original = [user,...past,conclusion,current,...ongoing]
  const projected = projectHistory(original)
  const older = projected.slice(1,1+past.length).filter(message=>message.role==='tool')
  assert.ok(older.reduce((size,message)=>size+message.content.length,0) <= 16*1024+12*512)
  assert.ok(older[0].content.length <= 512)
  assert.ok(older.at(-1).content.length > older[0].content.length)
  for (let i=0;i<older.length;i++) {
    assert.equal(older[i].tool_call_id,String(i))
    assert.match(older[i].content,/^beginning[\s\S]*ending$/)
    assert.ok(original[2+i*2].content.length>3072)
  }
  assert.strictEqual(projected[0],user)
  assert.strictEqual(projected.at(-5),conclusion)
  assert.strictEqual(projected.at(-4),current)
  assert.deepEqual(projected.slice(-3),ongoing)
})
