const byId = id => document.getElementById(id)
function render(state) {
  byId('status').textContent = state.text
  byId('authorize').disabled = state.busy
  byId('check').disabled = state.busy
  byId('confirmation').hidden = !state.code
  byId('code').textContent = state.code || ''
}
window.member.listen(render)
for (const name of ['portal','authorize','check','reopen']) {
  byId(name).onclick = () => window.member.action(name).catch(()=>{ byId('status').textContent = '请重试。' })
}
window.member.action('state').then(render)
