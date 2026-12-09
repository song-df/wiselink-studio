// Private, line-delimited IPC with the native shell. No browser receives refresh tokens.
const { spawn, spawnSync } = require('node:child_process')
const { mkdir, writeFile } = require('node:fs/promises')
const { join, dirname, delimiter } = require('node:path')
const { pathToFileURL } = require('node:url')
const { createInterface } = require('node:readline')
const { createMembership, portal } = require('./membership.cjs')
const { modelCatalog, openGateway, profile } = require('./gateway.cjs')

function stopHost(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
  else {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {}
  }
}

function workspace(cli, piCore, home, cwd, patch, token, onExit) {
  const child = spawn(
    process.execPath,
    [
      join(__dirname, 'workspace.mjs'),
      cli,
      'web',
      '--patch',
      patch,
      '--no-open',
      '--host',
      '127.0.0.1',
      '--port',
      '0',
    ],
    {
      cwd,
      env: { ...process.env, DSH_HOME: home, WLS_PI_CORE: piCore, WLS_SESSION_TOKEN: token },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    },
  )
  const ready = new Promise((resolve, reject) => {
    let url,
      pi = false,
      opened = false
    const timer = setTimeout(() => {
      reject(Error('Pi 工作区启动超时。'))
      stopHost(child)
    }, 90000)
    for (const io of [child.stdout, child.stderr])
      createInterface({ input: io }).on('line', (line) => {
        if (opened) return
        if (line === '[WiseLink] Pi driver ready') pi = true
        const match = line.match(/http:\/\/127\.0\.0\.1:\d+\/[^\s\x1b]*/)
        if (match && new URL(match[0]).searchParams.has('token')) url = match[0]
        if (pi && url) {
          opened = true
          clearTimeout(timer)
          resolve(url)
        }
      })
    child.once('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.once('exit', () => {
      clearTimeout(timer)
      if (opened) onExit(child)
      else reject(Error('Pi 工作区已退出，请重新打开应用。'))
    })
  })
  return { child, ready }
}

function desktopProfile(baseURL, names) {
  return [
    ...profile(baseURL, names),
    { id: 'ui-brand-official', disabled: true },
    { id: 'ui-settings-account', disabled: true },
    { id: 'ui-account-notifications', disabled: true },
    { id: 'llm-deepseek-account', disabled: true },
    { id: 'ui-settings-models', config: { credentialOnboarding: false } },
    { insert: [{ id: 'ui-brand-wiselink', name: pathToFileURL(join(__dirname, 'branding-host.mjs')).href }] },
  ]
}

function desktop({
  input = process.stdin,
  output = process.stdout,
  makeMember = createMembership,
  models = modelCatalog,
  gatewayFor = openGateway,
} = {}) {
  process.env.PATH = dirname(process.execPath) + delimiter + (process.env.PATH || '')
  const send = (type, data = {}) => output.write(JSON.stringify({ type, ...data }) + '\n')
  let stopUpdates
  let paths, member, host, gateway, verifying, verifyURL, accountRequest
  let seq = 0, accountCheckedAt = 0
  let closed = false, busy = false
  const pending = new Map()
  function credential(action, value) {
    return new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      send('credential', { id, action, value })
    })
  }
  const store = {
    read: () => credential('read'),
    save: (value) => credential('save', value),
    clear: () => credential('clear'),
  }
  const state = (text, busy = false, awaitingApproval = false) => send('state', { state: { text, busy, awaitingApproval } })
  function stop() {
    accountCheckedAt = 0
    accountRequest = undefined
    verifying?.abort()
    const previous = host
    host = undefined
    stopHost(previous)
    gateway?.close()
    gateway = undefined
  }
  function close() {
    stopUpdates?.()
    closed = true
    stop()
    for (const p of pending.values()) p.reject(Error('窗口已关闭'))
    pending.clear()
  }
  async function refresh() {
    if (!host || accountRequest || Date.now() - accountCheckedAt < 45000) return
    const current = host
    accountRequest = member.account()
    try {
      const value = await accountRequest
      if (host === current) {
        accountCheckedAt = Date.now()
        send('account', { value })
      }
    } finally {
      if (host === current) accountRequest = undefined
    }
  }
  async function openWorkspace() {
    const { root, cwd, cli, piCore } = paths
    send('page', { page: 'loading' })
    const names = await models(member.grant)
    if (!names.length) throw Error('当前账号没有可用的对话模型。')
    if (closed) return
    gateway = await gatewayFor(member.grant, names)
    const patch = join(root, 'managed-route.yml')
    await mkdir(root, { recursive: true, mode: 0o700 })
    await writeFile(
      patch,
      JSON.stringify(desktopProfile(gateway.baseURL, names)),
      { mode: 0o600 },
    )
    await mkdir(cwd, { recursive: true })
    if (closed) {
      stop()
      return
    }
    const running = workspace(cli, piCore, join(root, 'Harness'), cwd, patch, gateway.token, (child) => {
      if (host === child && !closed) send('fatal', { message: 'Pi 工作区已退出，请重新打开应用。' })
    })
    host = running.child
    const url = await running.ready
    if (closed || host !== running.child) return
    send('workspace', { url })
    void refresh()
  }
  async function check(action) {
    if (busy || host) return
    busy = true
    verifying = new AbortController()
    try {
      if (action === 'authorize') {
        state('正在检查会员授权…', true)
        await member.login(async ({ url }) => {
          verifyURL = url
          state('正在等待浏览器授权。', true, true)
          send('external', { url })
        }, verifying.signal)
      }
      await member.grant()
      await openWorkspace()
    } catch (e) {
      if (!closed) {
        stop()
        state(e.message || '授权未完成，请重试。')
        send('page', { page: 'member' })
      }
    } finally {
      busy = false
      verifyURL = undefined
      verifying = undefined
    }
  }
  async function receive(m) {
    if (m.type === 'credentialResult') {
      const p = pending.get(m.id)
      if (!p) return
      pending.delete(m.id)
      if (m.error) p.reject(Error('无法访问系统凭据存储。'))
      else p.resolve(m.value)
    } else if (m.type === 'init' && !member) {
      if (require.main === module) stopUpdates = require('./updates.cjs').watchUpdates(version => send('update', { version }))
      paths = m
      delete process.env.WISELINK_API_KEY
      member = makeMember({ store })
      await check('check')
    } else if (m.type === 'action' && member) {
      if (m.action === 'portal') send('external', { url: portal + '/studio/activate' })
      if (m.action === 'reopen' && verifyURL) send('external', { url: verifyURL })
      if (['check', 'authorize'].includes(m.action)) await check(m.action)
    } else if (m.type === 'logout' && host && !busy) {
      await store.clear()
      stop()
      member = makeMember({ store })
      state('请登录 WiseLink 并授权这台设备。')
      send('page', { page: 'member' })
    } else if (m.type === 'refresh') {
      await refresh()
    }
  }
  const lines = createInterface({ input })
  lines.on('line', (line) => {
    Promise.resolve()
      .then(() => receive(JSON.parse(line)))
      .catch(() => send('fatal', { message: '桌面服务未能完成操作，请重新打开应用。' }))
  })
  lines.once('close', () => {
    close()
    if (input === process.stdin) process.exit(0)
  })
  return close
}
module.exports = { desktop, desktopProfile }
if (require.main === module) desktop()
