// Exercise the actual installed Harness: load the managed overlay, authenticate,
// and load its frontend without calling a billed model.
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { desktopProfile } from '../app/desktop.cjs'

const [cli, piCore = process.env.WLS_PI_CORE] = process.argv.slice(2)
if (!cli || !piCore) throw Error('Pass the absolute paths to the DSH host and Pi core')
const dir = await mkdtemp(join(tmpdir(), 'wls-smoke-'))
const patch = join(dir,'route.yml')
await writeFile(patch, JSON.stringify(desktopProfile('http://127.0.0.1:1/v1', ['test-model'])))
const child = spawn(process.execPath, [fileURLToPath(new URL('../app/workspace.mjs', import.meta.url)),cli,'web','--patch',patch,'--host','127.0.0.1','--port','0','--no-open'], {
  cwd:dir, stdio:['ignore','pipe','pipe'], env:{...process.env, DSH_HOME:dir,WLS_PI_CORE:piCore,WLS_SESSION_TOKEN:'smoke-only'}
})
const exit = once(child,'exit')
let timer
try {
  const ready = new Promise((ok,no)=>{
    timer=setTimeout(()=>no(Error('Harness startup timeout')),90000)
    for (const stream of [child.stdout,child.stderr]) {
      createInterface({input:stream}).on('line',line=>{
        const url=line.match(/http:\/\/127\.0\.0\.1:\d+\/[^\s\x1b]*/)?.[0]
        if (url && new URL(url).searchParams.has('token')) ok(url)
      })
    }
    exit.then(()=>no(Error('Harness exited before readiness')),no)
  })
  const url = await ready
  const landing = await fetch(new URL('/plugins/wiselink-studio/assets/loading.html', url), { redirect: 'manual' })
  if (landing.status !== 200 || !landing.headers.get('content-type')?.startsWith('text/html') ||
      await landing.text() !== await readFile(new URL('../app/loading.html', import.meta.url), 'utf8')) {
    throw Error('The unauthenticated workspace handoff did not serve the bundled loading page')
  }
  const fontStyles = await fetch(new URL('./ui-font.css', landing.url), { redirect: 'manual' })
  if (!fontStyles.ok || !fontStyles.headers.get('content-type')?.startsWith('text/css') ||
      await fontStyles.text() !== await readFile(new URL('../app/ui-font.css', import.meta.url), 'utf8')) {
    throw Error('The workspace did not serve its bundled font stylesheet')
  }
  const login = await fetch(url,{redirect:'manual'})
  const cookie = login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
  if (!cookie) throw Error('Missing browser login cookie')
  const ui = await fetch(new URL('/',url),{headers:{cookie}})
  const html = await ui.text()
  if (!ui.ok || !html.includes('__DSH_BOOT__')) throw Error('Harness frontend did not load')
  if (!html.includes('wiselink-studio') || html.includes('@deepseek-ai/dsh-client-ui-brand-official')) throw Error('WiseLink branding plugin was not mounted')
  const logo = await fetch(new URL('/plugins/wiselink-studio/assets/Studio.png',url),{headers:{cookie}})
  if (!logo.ok || !Buffer.from(await logo.arrayBuffer()).equals(await readFile(new URL('../app/Studio.png',import.meta.url)))) throw Error('WiseLink logo was not served')
  for (const id of ['settings-account', 'account-notifications']) {
    if (html.includes('"id":"@deepseek-ai/dsh-client-ui-' + id + '"')) throw Error('Unexpected DSH account module: ' + id)
  }
  console.log('Harness frontend, process authentication, and WiseLink branding passed.')
} finally {
  clearTimeout(timer)
  child.kill()
  await exit
  await rm(dir,{recursive:true,force:true,maxRetries:3})
}
