window.__ModuleLoader__.load({
  id: 'wiselink-studio',
  factory(require) {
    const { jsx, jsxs } = require('react/jsx-runtime')
    const { useLayoutEffect, useRef, useState, useSyncExternalStore } = require('react')
    const { createPortal } = require('react-dom')
    const logo = require.asset('plugins/wiselink-studio/assets/Studio.png')
    const memberCenter = 'https://t.wiselink.cc/studio/activate'
    const accountStyles = `
@import url("/plugins/wiselink-studio/assets/ui-font.css");
html:root {
  --dsh-font-family-text-default: var(--pidash-ui-font);
  --dsw-font-family-brand: var(--dsw-font-family);
}
html body {
  --dsw-font-family-brand: var(--dsw-font-family);
  --wls-paper: #fbfaf7; --wls-rail: #f0eee7; --wls-surface: #fffefa;
  --wls-ink: #2a2824; --wls-muted: #68645d; --wls-rule: #d8d4ca;
  --wls-selected: #e5e1d7; --wls-tint: #e8d3c6; --wls-on-tint: #73452f;
}
html body[data-ds-dark-theme] {
  --wls-paper: #201f1c; --wls-rail: #262521; --wls-surface: #302f2b;
  --wls-ink: #f1eee7; --wls-muted: #bdb8ad; --wls-rule: #504d45;
  --wls-selected: #403d36; --wls-tint: #584236; --wls-on-tint: #f0c8ae;
}
html body, html body[data-ds-dark-theme] {
  --dsw-alias-bg-base: var(--wls-paper);
  --dsw-alias-bg-layer-1: var(--wls-surface);
  --dsw-alias-bg-layer-2: var(--wls-surface);
  --dsw-alias-bg-module-platform: var(--wls-rail);
  --dsw-alias-label-primary: var(--wls-ink);
  --dsw-alias-label-secondary: var(--wls-muted);
  --dsw-alias-border-l2: var(--wls-rule);
  --dsw-specific-sidebar-fill: var(--wls-rail);
  --dsw-specific-sidebar-nav-item-active: var(--wls-selected);
  --dsw-specific-sidebar-wash-top: transparent;
  --dsw-specific-sidebar-wash-bottom: transparent;
  background: var(--wls-paper);
}
[data-composer-seat] [data-composer-card] {
  background: var(--wls-surface); border: 1px solid var(--wls-rule);
  border-radius: 18px; box-shadow: 0 4px 14px color-mix(in srgb, var(--wls-ink) 6%, transparent);
}
[data-composer-seat] [class*="headline"]:has([data-slot="conversation.hero.brand.mark"]) {
  justify-content: flex-start; font: 500 clamp(28px, 3vw, 39px)/1.3 var(--dsw-font-family);
}
[data-shortcut-modal="settings"] {
  background: var(--wls-paper); color: var(--wls-ink);
}
body [data-shortcut-modal="settings"] > nav,
body [data-shortcut-modal="settings"] > [id] { background: var(--wls-rail); }
[data-shortcut-modal="settings"] nav [aria-current="true"] { background: var(--wls-selected); }
[data-shortcut-modal="settings"] [class*="themeCube"] {
  padding: 6px 12px; flex-direction: row; gap: 6px; border-radius: 7px;
}
[data-composer-seat] [class*="previewBadge"] { display: none; }
body [data-shortcut-modal="settings"] section:has(> h3) > :has(> [data-slot="settings.general.group"]) {
  padding: 0; border-radius: 0; border: none; background: transparent;
}
body [data-shortcut-modal="settings"] h2 {
  font: 500 30px/1.3 var(--dsw-font-family);
}
body [data-shortcut-modal="settings"] [class*="themeCube"][aria-pressed="true"] {
  background: var(--wls-selected); color: var(--wls-ink); border-color: var(--wls-rule);
}
@media (min-width: 768px) {
  html body [data-shortcut-modal="settings"] {
    position: absolute; inset: var(--dsh-frame-chrome-top, 0px) 0 0;
    width: auto; max-width: none; height: auto; border-radius: 0; box-shadow: none;
    grid-template-columns: clamp(205px, 20vw, 255px) minmax(0, 1fr);
  }
  html[data-windows-titlebar]:not([data-fullscreen]) body [data-shortcut-modal="settings"] { top: 40px; }
  [data-shortcut-modal="settings"] > nav,
  [data-shortcut-modal="settings"] > [id] { border-inline-end: 1px solid var(--wls-rule); }
  [data-shortcut-modal="settings"] > [class*="options"] { padding-inline: clamp(26px, 5vw, 78px); }
  [data-shortcut-modal="settings"] [class*="cubeRow"] { display: flex; flex-wrap: wrap; }
}
/* WebKit overlay scrollbars can leave the upstream stable gutter at zero. */
html[data-wls-overlay-gutter] [data-slot] [data-sidebar-list-area] {
  padding-right: calc(var(--dsh-sidebar-inline-padding) - 2px);
}
html[data-wls-overlay-gutter] [data-conversation-scroll]:not(:has([data-conversation-composer-overlay])) {
  padding-inline-end: calc(var(--dsh-chat-end-inset, 0px) + var(--dsh-scrollbar-width, 5px));
}
.wls-account-dock {
  --wls-sidebar-control-size: 32px;
  --wls-sidebar-glyph-size: 26px;
  --wls-week-color: #53a6d7;
  --wls-month-color: #d48469;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  padding: 4px 6px 2px;
  min-width: 0;
  font-size: 12px;
}
.wls-account-dock[data-compact] { align-items: center; padding-inline: 0; }
.wls-quota-button, .wls-account-link {
  display: grid;
  place-items: center;
  width: var(--wls-sidebar-control-size);
  height: var(--wls-sidebar-control-size);
  box-sizing: border-box;
  padding: 0;
  border-radius: 50%;
}
.wls-quota-button {
  color: inherit;
  background: transparent;
  border: 0;
  cursor: pointer;
}
.wls-quota-button svg, .wls-account-avatar {
  width: var(--wls-sidebar-glyph-size);
  height: var(--wls-sidebar-glyph-size);
}
.wls-quota-button path { fill: none; stroke-width: 4; stroke-linecap: round; }
.wls-quota-track { stroke: currentColor; opacity: .24; }
.wls-quota-week { stroke: var(--wls-week-color); }
.wls-quota-month { stroke: var(--wls-month-color); }
.wls-account-link {
  color: inherit;
  text-decoration: none;
}
.wls-account-dock:not([data-compact]) .wls-account-link {
  display: flex;
  align-items: center;
  width: auto;
  max-width: 100%;
  gap: 8px;
  padding-inline: 3px 6px;
  border-radius: 16px;
}
.wls-account-avatar {
  display: grid;
  flex: none;
  place-items: center;
  background: var(--wls-tint);
  color: var(--wls-on-tint);
  border-radius: 50%;
  font-weight: 600;
}
.wls-account-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wls-quota-card {
  position: fixed;
  inset: auto auto 86px 12px;
  width: min(246px, calc(100vw - 32px));
  box-sizing: border-box;
  padding: 12px 14px;
  margin: 0;
  color: var(--dsw-alias-text-primary, CanvasText);
  background: var(--dsw-alias-bg-base, Canvas);
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  border-radius: 10px;
  box-shadow: 0 8px 26px #0003;
  font: inherit;
}
.wls-quota-card div { display: flex; justify-content: space-between; gap: 14px; }
.wls-quota-card div + div { margin-top: 9px; }
.wls-quota-week-text::before, .wls-quota-month-text::before {
  content: '';
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 7px;
  border-radius: 50%;
}
.wls-quota-week-text::before { background: var(--wls-week-color); }
.wls-quota-month-text::before { background: var(--wls-month-color); }
.wls-managed-provider-note summary { cursor: pointer; }
li:has([data-wls-managed-provider]) :is([class*="rowActions"], [class*="rowTag"]),
div:has(> ul > li [data-wls-managed-provider]) > div:first-child > p { display: none; }
.wls-managed-provider-note { margin: 8px 0 0; font-size: 13px; }
.wls-settings-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 0; font-size: 14px; }
.wls-settings-row + .wls-settings-row { border-top: .5px solid var(--dsw-alias-border-l2); }
.wls-settings-row > span { flex: 1; min-width: 7em; }
.wls-settings-row :is(button,a) {
  padding: 6px 12px; border: 0; border-radius: var(--dsw-radius-md); text-decoration: none;
  background: var(--dsw-alias-bg-module-platform); color: inherit; font: inherit; cursor: pointer;
}
.wls-settings-row :is(button,a):hover { background: var(--dsw-alias-interactive-bg-hover); }
`

    function BrandMark({ size }) {
      return jsx('img', { src: logo, alt: '', width: size, height: size })
    }

    function BrandName() {
      return jsx('span', { children: 'PiDash', style: { fontWeight: 600, whiteSpace: 'nowrap' } })
    }

    function ManagedProviderNote({ provider, useManagedModels }) {
      const models = useManagedModels(snapshot => snapshot.value?.models)
      if (provider.settingsNs !== 'wiselink-managed-provider') return null
      return jsxs('div', { 'data-wls-managed-provider': true, className: 'wls-managed-provider-note', children: [
        jsx('p', { children: '会员模型随 WiseLink 授权提供。在对话输入框选择本次会话的模型。使用自己的密钥时，请选择「添加模型提供商」。' }),
        jsxs('details', { children: [
          jsx('summary', { children: '查看会员模型' }),
          jsx('ul', { children: (models ?? []).map(model =>
            jsx('li', { children: model.name || model.id }, model.id)) }),
        ] }),
      ] })
    }

    function percent(window) { return window ? window.used / window.limit * 100 : null }

    function Arc({ path, value, className }) {
      return jsxs('g', { children: [
        jsx('path', { d: path, className: 'wls-quota-track' }),
        value > 0 ? jsx('path', { d: path, className, pathLength: 100, strokeDasharray: `${Math.min(value, 100)} 100` }) : null,
      ] })
    }

    let accountSnapshot = { status: 'loading' }
    const accountListeners = new Set()
    const readAccount = () => accountSnapshot
    function subscribeAccount(listener) {
      accountListeners.add(listener)
      return () => accountListeners.delete(listener)
    }
    function accountLabel(snapshot) {
      return snapshot.username ?? snapshot.name ?? ({ expired: '授权已失效', restricted: '账号受限', loading: '读取账号中' }[snapshot.status] ?? 'WiseLink 已授权')
    }
    function actionButton(action, label) {
      return jsx('button', { type: 'button', onClick: () => window.wiseLinkDesktop.action(action), children: label })
    }
    function MemberSettings() {
      const snapshot = useSyncExternalStore(subscribeAccount, readAccount)
      return jsxs('div', { className: 'wls-settings-row', children: [
        jsx('span', { children: accountLabel(snapshot) }),
        jsx('a', { href: memberCenter, target: '_blank', rel: 'noreferrer', children: '打开会员中心' }),
        actionButton('logout', '退出账号'),
      ] })
    }
    function WindowSettings() {
      return jsxs('div', { children: [
        jsxs('div', { className: 'wls-settings-row', children: [
          jsx('span', { children: '界面缩放' }),
          actionButton('smaller', '缩小'), actionButton('normal', '实际大小'), actionButton('larger', '放大'),
        ] }),
        jsxs('div', { className: 'wls-settings-row', children: [
          jsx('span', { children: '工作区窗口' }),
          actionButton('fullscreen', '切换全屏'), actionButton('reload', '重新加载'),
        ] }),
      ] })
    }
    function SidebarAccount({ wide }) {
      const bridge = window.wiseLinkAccount
      const anchor = useRef(null)
      const [mount, setMount] = useState(null)
      const snapshot = useSyncExternalStore(subscribeAccount, readAccount)
      useLayoutEffect(() => {
        const footer = anchor.current?.closest('[data-slot="sidebar.footer.action"]')?.parentElement?.parentElement
        if (!footer) return
        // The action slot is above Settings. Append the account after both so tab order follows the layout.
        const target = document.createElement('div')
        footer.append(target)
        setMount(target)
        return () => target.remove()
      }, [bridge])
      if (!bridge) return null

      const week = percent(snapshot.week)
      const month = percent(snapshot.month)
      const format = value => value === null ? '暂不可用' : `${new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(value)}%`
      const summary = `周用量 ${format(week)}，月用量 ${format(month)}`
      const name = accountLabel(snapshot)
      const initials = snapshot.name ? Array.from(snapshot.name).slice(0, 2).join('').toLocaleUpperCase() : 'W'
      const account = jsxs('div', { className: 'wls-account-dock', 'data-compact': wide ? undefined : '', children: [
        jsx('button', { className: 'wls-quota-button', type: 'button', popoverTarget: 'wls-quota', title: summary,
          'aria-label': summary, children: jsxs('svg', { viewBox: '0 0 40 40', 'aria-hidden': true, children: [
            jsx('defs', { children: jsxs('linearGradient', { id: 'wls-coin-fill', children: [
              jsx('stop', { offset: '50%', stopColor: 'var(--wls-week-color)' }),
              jsx('stop', { offset: '50%', stopColor: 'var(--wls-month-color)' }),
            ] }) }),
            jsx(Arc, { path: 'M 2.5 18 A 17.6 17.6 0 0 1 37.5 18', value: week, className: 'wls-quota-week' }),
            jsx(Arc, { path: 'M 2.5 22 A 17.6 17.6 0 0 0 37.5 22', value: month, className: 'wls-quota-month' }),
            jsx('rect', { className: 'wls-quota-coin-hole', x: 16, y: 16, width: 8, height: 8, rx: .7,
              transform: 'rotate(90 20 20)', fill: 'url(#wls-coin-fill)',
            }),
          ] }) }),
        jsxs('section', { id: 'wls-quota', popover: 'auto', className: 'wls-quota-card', 'aria-label': '套餐用量', children: [
          jsxs('div', { children: [jsx('span', { className: 'wls-quota-week-text', children: '周用量（滚动 7 天）' }), jsx('strong', { children: format(week) })] }),
          jsxs('div', { children: [jsx('span', { className: 'wls-quota-month-text', children: '月用量（订阅周期）' }), jsx('strong', { children: format(month) })] }),
        ] }),
        jsxs(window.wiseLinkDesktop ? 'span' : 'a', { className: 'wls-account-link',
          ...(window.wiseLinkDesktop ? { title: name } : {
            href: memberCenter, target: '_blank', rel: 'noreferrer', title: `${name} · 打开会员中心`, 'aria-label': `${name}，打开会员中心`,
          }),
          children: [
            jsx('span', { className: 'wls-account-avatar', 'aria-hidden': true, children: initials }),
            wide ? jsx('span', { className: 'wls-account-name', dir: 'auto', children: name }) : null,
          ],
        }),
      ] })
      return jsxs('span', { hidden: true, ref: anchor, children: [mount && createPortal(account, mount)] })
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        if (navigator.vendor === 'Apple Computer, Inc.') {
          const probe = document.createElement('div')
          probe.style.cssText = 'position:absolute;visibility:hidden;width:100px;overflow-y:auto;scrollbar-gutter:stable'
          document.body.append(probe)
          document.documentElement.toggleAttribute('data-wls-overlay-gutter', probe.offsetWidth === probe.clientWidth)
          probe.remove()
          ctx.on('dispose', () => document.documentElement.removeAttribute('data-wls-overlay-gutter'))
        }
        const bridge = window.wiseLinkAccount
        if (bridge) {
          let active = true
          async function refresh() {
            const next = await bridge.read().catch(() => ({ status: 'unavailable' }))
            if (!active) return
            accountSnapshot = next
            for (const listener of accountListeners) listener()
          }
          void refresh()
          const timer = setInterval(refresh, 60000)
          window.addEventListener('wls-account-updated', refresh)
          window.addEventListener('focus', refresh)
          ctx.on('dispose', () => { active = false; clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('wls-account-updated', refresh) })
        }
        const title = document.querySelector('title')
        const updateTitle = () => {
          const branded = document.title.replace(/(^| — )DeepSeek Harness$/, '$1PiDash')
          if (branded !== document.title) document.title = branded
        }
        updateTitle()
        const observer = new MutationObserver(updateTitle)
        observer.observe(title, { childList: true, subtree: true })
        ctx.on('dispose', () => observer.disconnect())
        for (const icon of document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')) {
          icon.href = logo
          icon.type = 'image/png'
        }
        const stylesheet = document.createElement('style')
        stylesheet.textContent = accountStyles
        document.head.append(stylesheet)
        ctx.on('dispose', () => stylesheet.remove())
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action', id: 'wiselink-account',
        }, SidebarAccount))
        if (window.wiseLinkDesktop) {
          ctx.slots.inject('settings.general.group', () => ctx.slots.register({
            name: 'settings.general.group', id: 'wiselink-member', order: -20, label: () => 'WiseLink 会员',
          }, MemberSettings))
          ctx.slots.inject('settings.general.group', () => ctx.slots.register({
            name: 'settings.general.group', id: 'wiselink-window', order: 15, label: () => '桌面窗口',
          }, WindowSettings))
        }
        ctx.inject(['configForms'], forms => forms.slots.inject('settings.models.provider-card', () => forms.slots.register({
          name: 'settings.models.provider-card', key: 'llm-pi-ai',
          inject: () => ({ hooks: { managedModels: forms.configForms.get('wiselink-managed-provider') } }),
        }, ManagedProviderNote)))
        ctx.slots.inject('sidebar.brand.mark', () =>
          ctx.slots.register({ name: 'sidebar.brand.mark' }, BrandMark))
        ctx.slots.inject('sidebar.brand.name', () =>
          ctx.slots.register({ name: 'sidebar.brand.name' }, BrandName))
        ctx.slots.inject('conversation.hero.brand.mark', () =>
          ctx.slots.register({ name: 'conversation.hero.brand.mark' }, BrandMark))
      },
    }
  },
})
