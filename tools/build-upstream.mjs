import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'

const commit = '841f76d3c51966375ebed9b25512ebce4ac02079'
const repo = resolve(process.argv[2] || 'upstream')
if (!existsSync(repo)) {
  execFileSync('git', ['clone', '--depth', '1', '--branch', 'dsh-v0.2.3-alpha.3',
    'https://github.com/deepseek-ai/deepseek-harness.git', repo], {stdio:'inherit'})
}
const rev = execFileSync('git', ['rev-parse','HEAD'], {cwd:repo,encoding:'utf8'}).trim()
if (rev !== commit) throw Error('源码提交不匹配：' + rev)
const html = join(repo, 'apps/web/index.html')
writeFileSync(html, readFileSync(html, 'utf8')
  .replace(/<title>[^<]*<\/title>/, '<title>WiseLink Studio</title>')
  .replace(/(name="apple-mobile-web-app-title" content=")[^"]*/, '$1WiseLink Studio'))
const manifest = join(repo, 'apps/web/public/manifest.webmanifest')
const pwa = JSON.parse(readFileSync(manifest,'utf8'))
writeFileSync(manifest, JSON.stringify({...pwa, name:'WiseLink Studio', short_name:'WiseLink'},null,2)+'\n')
const runner = process.platform === 'win32' ? 'cmd.exe' : 'corepack'
const prefix = process.platform === 'win32' ? ['/d','/c','corepack','pnpm'] : ['pnpm']
for (const args of [['install','--frozen-lockfile'], ['run','build']]) {
  execFileSync(runner, [...prefix,...args], {cwd:repo,stdio:'inherit'})
}
console.log('WLS_DSH_CLI=' + join(repo,'apps/cli/lib/bin.js'))
