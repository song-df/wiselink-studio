const {test} = require('node:test')
const assert = require('node:assert/strict')
const {portal,createMembership} = require('../app/membership.cjs')
const {openGateway,alias} = require('../app/gateway.cjs')

function platform(opts={}) {
  const start = Date.UTC(2026,11,4)
  let time=start, saved=opts.saved, refreshes=0, grants=0, accountReads=0
  const waits=[], requests=[], polls=[...(opts.polls || ['ok'])]
  const grant={membership_status:'active', membership_expires_at:new Date(start+86400000).toISOString(),audience:'https://api.wiselink.cc',model_token:'model-ticket',expires_in:120}
  const config={issuer:portal,device_authorization_endpoint:portal+'/device',token_endpoint:portal+'/token',wiselink_membership_endpoint:portal+'/grant',...opts.config}
  const store={read:async()=>saved,save:async value=>{saved=value},clear:async()=>{saved=undefined}}
  const member=createMembership({store,now:()=>time,sleep:async ms=>{waits.push(ms);time+=ms},
    request:async(url,init)=>{
      requests.push(url)
      assert.equal(init.redirect,'error')
      if (url.endsWith('/.well-known/oauth-authorization-server')) return Response.json(config)
      if (url.endsWith('/device')) return Response.json({user_code:'ABCD-2345',device_code:'private-device',interval:2,expires_in:120,verification_uri:portal+'/activate',...opts.device})
      if (url.endsWith('/token')) {
        const form=init.body
        assert.equal(form.get('client_id'),'wiselink-studio')
        if (form.get('grant_type')==='refresh_token') {
          refreshes++
          if (opts.revoked) return Response.json({error:'invalid_grant'},{status:400})
        } else {
          assert.equal(form.get('device_code'),'private-device')
          const state=polls.shift()
          if (state!=='ok') return Response.json({error:state},{status:400})
        }
        return Response.json({token_type:'Bearer',access_token:'platform-access',refresh_token:'rotated',expires_in:120})
      }
      assert.equal(init.headers.authorization,'Bearer platform-access')
      if (url === portal+'/account') {
        const status = opts.accountStatuses?.[accountReads++] ?? 200
        return Response.json(opts.account || {}, {status})
      }
      assert.equal(url,portal+'/grant')
      assert.deepEqual(JSON.parse(init.body),{audience:'https://api.wiselink.cc'})
      grants++
      return opts.reject ? Response.json(opts.reject.data,{status:opts.reject.status}) : Response.json({...grant,...opts.grant})
    }})
  return {member,waits,requests,stats:()=>({refreshes,grants,saved})}
}
test('fresh installation never calls a model or opens an unauthenticated workspace',async()=>{
  const p=platform()
  await assert.rejects(p.member.grant(),{code:'login'})
  assert.deepEqual(p.requests,[])
})
test('device authorization waits for approval, respects slow_down and obtains a separate model ticket',async()=>{
  const p=platform({polls:['authorization_pending','slow_down','ok']})
  let visible
  await p.member.login(state=>{visible=state})
  assert.deepEqual(visible,{url:portal+'/activate?user_code=ABCD-2345'})
  assert.deepEqual(p.waits,[2000,2000,7000])
  assert.equal(await p.member.grant(),'model-ticket')
  assert.deepEqual(p.stats(),{refreshes:0,grants:1,saved:'rotated'})
})
test('denied, expired and canceled authorization never persist credentials',async()=>{
  for (const [wire,code] of [['access_denied','denied'],['expired_token','expired']]) {
    const p=platform({polls:[wire]})
    await assert.rejects(p.member.login(()=>{}),{code})
    assert.equal(p.stats().saved,undefined)
  }
  const p=platform(), ac=new AbortController()
  await assert.rejects(p.member.login(()=>ac.abort(),ac.signal))
  assert.equal(p.stats().saved,undefined)
})
test('verification link keeps portal parameters and binds the current request once',async()=>{
  const p=platform({device:{verification_uri_complete:portal+'/activate?ref=desktop&user_code=stale&user_code=duplicate'}})
  await p.member.login(({url})=>{
    const params=new URL(url).searchParams
    assert.equal(params.get('ref'),'desktop')
    assert.deepEqual(params.getAll('user_code'),['ABCD-2345'])
  })
})
test('expired or untrusted grants cannot be sent to New API',async()=>{
  for (const [grant,code] of [[{membership_expires_at:'2001-01-01T00:00:00Z'},'inactive'],[{audience:'https://example.org'},'setup'],[{expires_in:99999},'setup'],[{membership_status:'expired'},'inactive']]) {
    const p=platform({saved:'stored',grant})
    await assert.rejects(p.member.grant(),{code})
  }
})
test('reject off-site verification and discovery endpoints',async()=>{
  for(const opts of [{config:{token_endpoint:'https://example.org/token'}},{device:{verification_uri:'http://t.wiselink.cc/activate'}},{device:{verification_uri_complete:'https://example.org/activate'}}]) {
    const p=platform(opts)
    await assert.rejects(p.member.login(()=>assert.fail('opened unsafe URL')),{code:'setup'})
  }
})
test('rotate refresh tokens once across simultaneous requests; revoked login requires sign-in',async()=>{
  const p=platform({saved:'old'})
  await Promise.all([p.member.grant(),p.member.grant()])
  assert.deepEqual(p.stats(),{saved:'rotated',refreshes:1,grants:2})
  const denied=platform({saved:'old',revoked:true})
  await assert.rejects(denied.member.grant(),{code:'login'})
  assert.equal(denied.stats().saved,undefined)
})
test('each request rechecks membership; blocked or exhausted accounts never reach a model',async t=>{
  for (const [error,status] of [['membership_required',403],['device_revoked',403],['quota_exhausted',429]]) {
    const p=platform({saved:'old',reject:{data:{error},status}})
    let invoked=false
    const relay=await openGateway(p.member.grant,'actual',async()=>{invoked=true})
    t.after(()=>relay.close())
    const res=await fetch(relay.baseURL+'/chat/completions',{method:'POST',headers:{authorization:'Bearer '+relay.token},body:JSON.stringify({model:alias,messages:[]})})
    assert.equal(res.status,status)
    assert.equal(invoked,false)
  }
})

test('an unadvertised or foreign account endpoint leaves model authorization working',async()=>{
  for (const config of [{}, {wiselink_account_endpoint:'https://example.org/account'}]) {
    const p=platform({saved:'old',config})
    assert.deepEqual(await p.member.account(),{status:'unavailable'})
    assert.equal(await p.member.grant(),'model-ticket')
    assert.ok(p.requests.every(url=>url.startsWith(portal)))
  }
})

test('account summary returns only the display name and valid quota windows',async()=>{
  const p=platform({saved:'old',config:{wiselink_account_endpoint:portal+'/account'},account:{
    user:{display_name:'  宋站长  ',username:'tester',email:'private@example.org'}, credential:'private',
    usage:{week:{used:80,limit:100},month:{used:12,limit:0}},
  }})
  assert.deepEqual(await p.member.account(),{status:'ready',name:'宋站长',username:'tester',week:{used:80,limit:100},month:null})
  assert.equal(p.stats().grants,0)
})

test('expired account access retries once without calling the model grant',async()=>{
  const config={wiselink_account_endpoint:portal+'/account'}
  const p=platform({saved:'old',config,accountStatuses:[401,200],account:{user:{username:'tester'}}})
  assert.deepEqual(await p.member.account(),{status:'ready',name:'tester',username:'tester',week:null,month:null})
  assert.equal(p.stats().refreshes,2)
  assert.equal(p.stats().grants,0)
  const expired=platform({saved:'old',config,accountStatuses:[401,401]})
  assert.deepEqual(await expired.member.account(),{status:'expired'})
  const restricted=platform({saved:'old',config,accountStatuses:[403]})
  assert.deepEqual(await restricted.member.account(),{status:'restricted'})
})
