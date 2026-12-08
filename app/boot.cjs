const { existsSync, mkdirSync, mkdtempSync, copyFileSync, readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs')
const { join, dirname, resolve } = require('node:path')
const { spawnSync, spawn } = require('node:child_process')
const { createHash } = require('node:crypto')

const cache = process.argv[2]
const args = process.argv.slice(3)
const identity = 'harness-0.2.3-alpha.3-electron-44.11.5-r1'
const runtime = join(cache, identity)
const nodeDir = dirname(process.execPath)
process.env.PATH = nodeDir + require('node:path').delimiter + process.env.PATH
const buildEnv = { ...process.env }
delete buildEnv.WISELINK_API_KEY
const mac = process.platform === 'darwin'
const npm = mac ? resolve(nodeDir, '../lib/node_modules/npm/bin/npm-cli.js') : join(nodeDir, 'node_modules/npm/bin/npm-cli.js')
const electronDist = dir => join(dir, 'node_modules', 'electron', 'dist')
const engine = dir => join(electronDist(dir),
  mac ? 'Electron.app/Contents/MacOS/Electron' : 'electron.exe')
const cli = dir => join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')

function macEngine() {
  const bundledIcon = join(__dirname, '..', 'Studio.icns')
  const icon = readFileSync(existsSync(bundledIcon) ? bundledIcon : join(__dirname, '..', 'platform', 'icons', 'Studio.icns'))
  // The icon is sealed into the signed runtime. Use a new cached bundle when the icon changes.
  const iconVersion = createHash('sha256').update(icon).digest('hex').slice(0, 16)
  const brandDir = join(electronDist(runtime), 'brand-' + iconVersion)
  const executable = join(brandDir, 'WiseLink Studio.app', 'Contents', 'MacOS', 'WiseLink Studio')
  if (existsSync(executable)) return executable

  const staging = mkdtempSync(join(electronDist(runtime), 'brand-build-'))
  const stagedBundle = join(staging, 'WiseLink Studio.app')
  const contents = join(stagedBundle, 'Contents')
  const plist = join(contents, 'Info.plist')
  function command(program, args) {
    const result = spawnSync(program, args, { stdio: 'inherit' })
    if (result.error || result.status !== 0) throw Error('无法准备 WiseLink Studio 的 macOS 运行组件。')
  }

  try {
    command('/bin/cp', ['-cR', join(electronDist(runtime), 'Electron.app'), stagedBundle])
    renameSync(join(contents, 'MacOS', 'Electron'), join(contents, 'MacOS', 'WiseLink Studio'))
    for (const key of ['CFBundleName', 'CFBundleDisplayName', 'CFBundleExecutable']) {
      command('/usr/bin/plutil', ['-replace', key, '-string', 'WiseLink Studio', plist])
    }
    command('/usr/bin/plutil', ['-replace', 'CFBundleIdentifier', '-string', 'cc.wiselinkstudio.desktop.runtime', plist])
    command('/usr/bin/plutil', ['-replace', 'CFBundleIconFile', '-string', 'Studio.icns', plist])
    writeFileSync(join(contents, 'Resources', 'Studio.icns'), icon)
    command('/usr/bin/codesign', ['--force', '--sign', '-', stagedBundle])
    try { renameSync(staging, brandDir) } catch (error) {
      if (!existsSync(executable)) throw error
    }
    return executable
  } finally { rmSync(staging, { force: true, recursive: true }) }
}

function run(argv, cwd) {
  const result = spawnSync(process.execPath, argv, { cwd, env: buildEnv, stdio: 'inherit', windowsHide: true })
  if (result.error || result.status !== 0) throw Error('运行组件安装失败。请检查网络后重试。')
}
function windowsProgress(stage) {
  if (process.platform === 'win32' && process.env.WLS_WINDOWS_LAUNCHER === '1') console.log('WLS:' + stage)
}
async function start() {
  mkdirSync(cache, { recursive: true, mode: 0o700 })
  if (!existsSync(engine(runtime)) || !existsSync(cli(runtime))) {
    windowsProgress('desktop')
    const staging = mkdtempSync(join(cache, 'install-'))
    try {
      copyFileSync(join(__dirname, 'package.json'), join(staging, 'package.json'))
      run([npm, 'install', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org'], staging)
      if (!existsSync(engine(staging))) run([join(staging, 'node_modules/electron/install.js')], staging)
      if (!existsSync(engine(staging)) || !existsSync(cli(staging))) throw Error('下载的桌面组件不完整。')
      try { renameSync(staging, runtime) } catch (error) {
        if (!existsSync(engine(runtime)) || !existsSync(cli(runtime))) throw error
      }
    } finally { rmSync(staging, { force: true, recursive: true }) }
  }
  const executable = mac ? macEngine() : engine(runtime)
  const piDir = join(cache, 'pi-loop-1.8.0')
  const piEntry = dir => join(dir, 'node_modules', '@earendil-works', 'pi-agent-core', 'dist', 'index.js')
  if (!existsSync(piEntry(piDir))) {
    windowsProgress('pi')
    const stage = mkdtempSync(join(cache, 'pi-install-'))
    try {
      writeFileSync(join(stage, 'package.json'), JSON.stringify({private:true, dependencies:{'@earendil-works/pi-agent-core':'1.8.0'}}))
      run([npm, 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org'], stage)
      if (!existsSync(piEntry(stage))) throw Error('Pi 组件不完整。')
      try { renameSync(stage, piDir) } catch (error) { if (!existsSync(piEntry(piDir))) throw error }
    } finally { rmSync(stage, {recursive:true, force:true}) }
  }
  if (args.includes('--prepare-only')) return
  const child = spawn(executable, [__dirname, ...args], {
    env: { ...process.env, WLS_PI_CORE: piEntry(piDir), WLS_NODE: process.execPath, WLS_DSH_CLI: process.env.WLS_DSH_CLI || cli(runtime) },
    stdio: 'inherit'
  })
  child.once('spawn', () => windowsProgress('ready'))
  await new Promise((ok, no) => { child.once('error', no); child.once('exit', code => code === 0 ? ok() : no(Error('桌面进程已退出。'))) })
}
start().catch(error => { console.error(error.message); process.exitCode = 1 })
