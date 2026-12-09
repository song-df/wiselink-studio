import { readFileSync } from 'node:fs'

export function apply(ctx) {
  // The loading page and its stylesheet are needed before the workspace cookie exists.
  ctx.inject(['webServer'], (web) => {
    for (const [file, type] of [['loading.html', 'text/html'], ['ui-font.css', 'text/css']]) {
      const content = readFileSync(new URL(file, import.meta.url), 'utf8')
      web.effect(() => web.webServer.register({
        kind: 'exact',
        path: '/plugins/wiselink-studio/assets/' + file,
        auth: 'anonymous',
        resource: (request) => new Response(request.method === 'HEAD' ? null : content, {
          headers: { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store' },
        }),
      }), 'PiDash ' + file)
    }
  })
}
