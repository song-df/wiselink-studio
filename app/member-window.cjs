const { ipcMain, shell } = require('electron')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { portal, MembershipError } = require('./membership.cjs')

async function requireMember(win, member) {
  const page = join(__dirname,'member.html')
  let reason
  try { await member.grant(); return true }
  catch (err) { reason = err instanceof MembershipError ? err.message : '无法读取本机登录记录，请重新授权。' }
  const controller = new AbortController()
  let complete, verifyURL
  const done = new Promise(resolve=>{complete=resolve})
  let state = {text:reason,busy:false,code:''}
  const send = (text,busy=false,code='') => {
    state = {text,busy,code}
    if (!win.isDestroyed()) win.webContents.send('studio:member-state',state)
  }
  const closed = () => { controller.abort(); complete(false) }
  win.once('closed',closed)
  ipcMain.handle('studio:membership', async (event,action) => {
    if (win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url !== pathToFileURL(page).href) throw Error('Unauthorized frame')
    if (action === 'state') return state
    if (action === 'portal') return shell.openExternal(portal + '/studio/activate')
    if (action === 'reopen' && verifyURL) return shell.openExternal(verifyURL)
    if (state.busy || !['authorize','check'].includes(action)) return
    send('正在检查会员授权…',true)
    try {
      if (action === 'authorize') {
        await member.login(async ({url,code}) => {
          verifyURL = url
          send('请在平台核对设备确认码并同意授权。',true,code)
          await shell.openExternal(url)
        },controller.signal)
      }
      await member.grant()
      send('会员已生效，正在打开工作区…',true)
      complete(true)
    } catch (err) {
      if (!controller.signal.aborted) send(err instanceof MembershipError ? err.message : '授权未完成，请重试。')
    } finally { verifyURL = undefined }
  })
  try {
    await win.loadFile(page)
    win.show()
    return await done
  } finally {
    ipcMain.removeHandler('studio:membership')
    win.removeListener('closed',closed)
    controller.abort()
  }
}
module.exports = {requireMember}
