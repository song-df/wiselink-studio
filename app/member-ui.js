const byId = id => document.getElementById(id)
function render(state) {
  byId('status').textContent = state.awaitingApproval || state.text === '请登录 WiseLink 并授权这台设备。' ? '' : state.text
  byId('authorize').disabled = state.busy
  byId('check').disabled = state.busy
  byId('signin').hidden = Boolean(state.awaitingApproval)
  byId('confirmation').hidden = !state.awaitingApproval
}
window.member.listen(render)
for (const name of ['portal','authorize','check','reopen']) {
  byId(name).onclick = () => window.member.action(name).catch(()=>{ byId('status').textContent = '请重试。' })
}
window.member.action('state').then(render)
