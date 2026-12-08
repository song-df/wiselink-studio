import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

// Keep the CLI's own argv and canonical module tree, including on Windows.
process.argv.splice(1, 1)
const cli = realpathSync.native(process.argv[1])
process.argv[1] = cli
await import('./pi-register.mjs')
const { runCli } = await import(pathToFileURL(cli).href)
const runtime = createRequire(process.env.WLS_PI_CORE)
const pnpm = join(dirname(runtime.resolve('pnpm')), runtime('pnpm').bin.pnpm)
await runCli({ packageManager: { command: process.execPath, args: [pnpm], env: {} } })
