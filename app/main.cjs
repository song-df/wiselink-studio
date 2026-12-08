const { app, BrowserWindow, dialog, safeStorage, shell, Menu, ipcMain } = require('electron')
const { spawn, spawnSync } = require('node:child_process')
const { mkdir, readFile, writeFile, rename, rm } = require('node:fs/promises')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { createInterface } = require('node:readline')
const { modelCatalog, openGateway, profile } = require('./gateway.cjs')

app.setName('WiseLink Studio')
const root = join(app.getPath('appData'), 'WiseLink Studio')
app.setPath('userData', root)
let win, host, gateway, quitting = false
const {createMembership, portal} = require('./membership.cjs')
const {requireMember} = require('./member-window.cjs')
const sessionFile = join(root, 'member-session.enc')
const member = createMembership({store:{
  async read() {
    let encrypted
    try { encrypted = await readFile(sessionFile) }
    catch (error) { if (error.code === 'ENOENT') return null; throw error }
    return safeStorage.decryptString(encrypted)
  },
  async save(value) {
    if (!safeStorage.isEncryptionAvailable()) throw Error('系统登录凭据存储不可用。')
    await writeFile(sessionFile + '.tmp', safeStorage.encryptString(value), {mode:0o600})
    await rename(sessionFile + '.tmp', sessionFile)
  },
  async clear() { await rm(sessionFile,{force:true}) }
}})

function launch(cli, env, workspace, patch) {
  const register = pathToFileURL(join(__dirname, 'pi-register.mjs')).href
  const child = spawn(process.env.WLS_NODE, ['--import', register, cli, 'web', '--patch', patch, '--no-open', '--host', '127.0.0.1', '--port', '0'], {
    env, cwd: workspace, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32'
  })
  host = child
  return new Promise((resolve, reject) => {
    let ready = false, piReady = false, hostURL
    const timer = setTimeout(() => reject(Error('Pi 工作区启动超时，请检查运行组件是否完整。')), 90000)
    for (const stream of [child.stdout, child.stderr]) {
      createInterface({ input: stream }).on('line', line => {
        const match = line.match(/http:\/\/127\.0\.0\.1:\d+\/[^\s\x1b]*/)
        if (ready) return
        if (line === '[WiseLink] Pi driver ready') piReady = true
        if (match) {
          const url = new URL(match[0])
          if (url.searchParams.has('token')) hostURL = url
        }
        if (hostURL && piReady) { clearTimeout(timer); ready = true; resolve(hostURL) }
      })
    }
    child.once('error', err => { clearTimeout(timer); reject(err) })
    child.once('exit', code => {
      clearTimeout(timer)
      host = undefined
      const msg = 'Harness 已退出（' + code + '）。请重新打开应用。'
      if (!ready) reject(Error(msg))
      else if (!quitting) { dialog.showErrorBox('WiseLink Studio', msg); app.quit() }
    })
  })
}

async function main() {
  await mkdir(root, { recursive: true, mode: 0o700 })
  delete process.env.WISELINK_API_KEY
  const icon = join(__dirname, 'Studio.png')
  app.dock?.setIcon(icon)
  win = new BrowserWindow({ width: 1200, height: 840, minWidth: 680, minHeight: 460, title: 'WiseLink Studio', icon,
    autoHideMenuBar: false, webPreferences: { preload:join(__dirname,'member-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'persist:wiselink' } })
  win.on('page-title-updated', event => event.preventDefault())
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{label:app.name, role:'appMenu'}] : []), {role:'editMenu'}, {role:'viewMenu'},
    {label:'会员',submenu:[
      {label:'打开会员中心',click:()=>shell.openExternal(portal + '/studio/activate')},
      {label:'退出会员账号并重新登录',click:async()=>{
        const {response} = await dialog.showMessageBox(win,{type:'question',message:'退出账号将关闭当前工作区，重新打开登录页。',buttons:['取消','退出账号'],cancelId:0})
        if (response === 1) { await rm(sessionFile,{force:true}); app.relaunch(); app.quit() }
      }}
    ]}
  ]))
  await win.loadFile(join(__dirname, 'loading.html'))
  if (!await requireMember(win,member)) return
  await win.loadFile(join(__dirname,'loading.html'))
  const models = await modelCatalog(member.grant)
  if (!models.length) throw Error('当前账号没有可用的对话模型，请到会员中心检查订阅。')
  gateway = await openGateway(member.grant, models)
  const patch = join(root, 'managed-route.yml')
  const branding = { id: 'ui-brand-wiselink', name: pathToFileURL(join(__dirname, 'branding-host.mjs')).href }
  await writeFile(patch, JSON.stringify([
    ...profile(gateway.baseURL, models), { id: 'ui-brand-official', disabled: true },
    { id: 'ui-settings-account', disabled: true }, { insert: [branding] },
  ]), { mode: 0o600 })
  const workspace = join(app.getPath('documents'), 'WiseLink Studio')
  await mkdir(workspace, { recursive: true })
  const env = { ...process.env, DSH_HOME: join(root, 'Harness'), WLS_SESSION_TOKEN: gateway.token }
  delete env.WISELINK_API_KEY
  // Prefer an administrator-built checkout of the pinned upstream revision.
  const cli = process.env.WLS_DSH_CLI || join(__dirname, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
  const url = await launch(cli, env, workspace, patch)
  const contents = win.webContents
  let accountRequest, accountSnapshot, accountCheckedAt = 0
  ipcMain.handle('studio:account', async event => {
    const frame = event.senderFrame
    if (event.sender !== contents || !frame || frame !== contents.mainFrame || new URL(frame.url).origin !== url.origin) {
      throw Error('Unauthorized frame')
    }
    if (accountSnapshot && Date.now() - accountCheckedAt < 45000) return accountSnapshot
    accountRequest ??= member.account().then(snapshot => {
      accountSnapshot = snapshot
      accountCheckedAt = Date.now()
      return snapshot
    }).finally(() => { accountRequest = undefined })
    return accountRequest
  })
  // Random listening ports give each launch a different upstream cookie name.
  const cookies = contents.session.cookies
  for (const cookie of await cookies.get({domain:'127.0.0.1'})) {
    if (cookie.name.startsWith('dsh-auth-')) await cookies.remove(url.origin, cookie.name)
  }
  contents.on('will-navigate', (event, target) => {
    if (new URL(target).origin !== url.origin) event.preventDefault()
  })
  contents.setWindowOpenHandler(({url: target}) => {
    const u = new URL(target)
    if (u.protocol === 'https:' && !u.username && !u.password) void shell.openExternal(u.href)
    return {action:'deny'}
  })
  await win.loadURL(url.href)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win) { win.restore(); win.focus() } })
  app.whenReady().then(main).catch(err => { dialog.showErrorBox('WiseLink Studio', err.message); app.quit() })
}
app.on('window-all-closed', () => app.quit())
app.on('before-quit', () => {
  quitting = true
  gateway?.close()
  if (host?.pid) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(host.pid), '/T', '/F'], {windowsHide:true})
    else { try { process.kill(-host.pid, 'SIGTERM') } catch {} }
  }
})
