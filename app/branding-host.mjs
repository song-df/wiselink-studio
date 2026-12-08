import { readFileSync } from 'node:fs'

export function apply(ctx) {
  // The generic plugin asset route only serves fonts and images. The desktop
  // shell needs an HTML document on the workspace origin before exchanging its token.
  const page = readFileSync(new URL('./loading.html', import.meta.url), 'utf8')
  ctx.inject(['webServer'], (web) => {
    web.effect(() => web.webServer.register({
      kind: 'exact',
      path: '/plugins/wiselink-studio/assets/loading.html',
      auth: 'anonymous',
      resource: (request) => new Response(request.method === 'HEAD' ? null : page, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
      }),
    }), 'WiseLink workspace loading page')
  })
}
