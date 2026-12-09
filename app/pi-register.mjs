// The pinned DSH driver has no public single-inference method. Substitute these
// two private boundaries in the Studio host. Keep its own admission,
// live stream, retry, persistence, error recovery and service instance.
import { createHash } from 'node:crypto'
import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'

const runtime = createRequire(process.argv[1])
const driver = pathToFileURL(runtime.resolve('@deepseek-ai/dsh-agent-loop')).href
const bridge = new URL('./pi-turn.mjs', import.meta.url).href
const digest = '84b6ac512740d02017ca87bee00e15902f6b2759b4e9c6370c71f0af5a9ee241'

registerHooks({
  load(url, options, next) {
    const loaded = next(url, options)
    if (url !== driver) return loaded
    const code = Buffer.from(loaded.source).toString()
    if (createHash('sha256').update(code).digest('hex') !== digest) {
      throw Error('当前工作区组件版本与 Pi 不兼容，请使用随 PiDash 分发的固定版本。')
    }
    const turn = code.indexOf('\t\tlet target = "next-turn";', code.indexOf('\tasync turn()'))
    const catchTurn = code.indexOf('\n\t\t} catch (error) {\n\t\t\tconst cause = abortedCancelCause(signal);', turn)
    const split = code.indexOf('\t\t\t\tif (finish.kind === "max-tokens") return', catchTurn)
    const catchStream = code.indexOf('\n\t\t\t} catch (error) {\n\t\t\t\tif (!live.ended)', split)
    if (!(turn > 0 && catchTurn > turn && split > catchTurn && catchStream > split)) throw Error('DSH 适配点缺失')
    const source = 'import { runPiTurn } from ' + JSON.stringify(bridge) + ';\n' +
      code.slice(0, turn) + `\t\ttry {
            const outcome = await runPiTurn(this, phase, turn, signal, ToolCallRecovery);
            turnEnds = outcome.reason;
            if (outcome.stop) return false;` +
      code.slice(catchTurn, split) + '\t\t\t\treturn { message, finish };' + code.slice(catchStream) +
      '\nconsole.error("[WiseLink] Pi driver ready");\n'
    return { ...loaded, source }
  }
})
