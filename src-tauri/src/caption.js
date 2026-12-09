// Shared 40px caption geometry with the workspace's Windows sidebar and overlays.
;(() => {
  const call = (action) => window.__TAURI_INTERNALS__.invoke('window_action', { action })
  const workspace = location.hostname === '127.0.0.1'
  if (workspace) window.wiseLinkDesktop = { action: call }
  function mount() {
    const root = document.documentElement
    root.dataset.windowsTitlebar = ''
    root.style.setProperty('--dsh-windows-titlebar-height', '40px')
    const bar = document.createElement('div')
    bar.id = 'wls-caption'
    bar.setAttribute('role', 'toolbar')
    bar.setAttribute('aria-label', '窗口标题栏')
    root.appendChild(bar)
    const ui = bar.attachShadow({ mode: 'open' })
    const css = new CSSStyleSheet()
    css.replaceSync(`
      :host{position:fixed;inset:0 0 auto;z-index:1100;display:flex;height:40px;pointer-events:none;
        color:var(--dsw-alias-text-primary,CanvasText);font:13px var(--pidash-ui-font,"Microsoft YaHei UI","Microsoft YaHei",sans-serif)}
      .space,.actions{display:flex;align-items:center;pointer-events:auto}
      .space{flex:1;min-width:16px;align-self:stretch;user-select:none}
      .actions{align-self:stretch}
      button{appearance:none;background:transparent;color:inherit;border:0;font:inherit;cursor:default}
      .actions button{height:100%;width:46px;display:grid;place-items:center}
      button:hover{background:color-mix(in srgb,currentColor 10%,transparent)}
      button:focus-visible{outline:2px solid Highlight;outline-offset:-3px}
      .actions .close:hover{background:#c42b1c;color:white}
      i{display:inline-block;width:10px;height:10px;position:relative;box-sizing:border-box}
      .minimize i{height:1px;background:currentColor}.maximize i{border:1px solid currentColor}
      .restored i{width:9px;height:9px;box-shadow:2px -2px 0 -1px Canvas,2px -2px 0 0 currentColor}
      .close i:before,.close i:after{content:"";position:absolute;left:4px;top:-1px;width:1px;height:13px;background:currentColor;transform:rotate(45deg)}
      .close i:after{transform:rotate(-45deg)}
      :host([hidden]){display:none}
    `)
    ui.adoptedStyleSheets = [css]
    const section = (cls) => {
      const el = document.createElement('div')
      el.className = cls
      ui.append(el)
      return el
    }
    const space = section('space')
    // Leave the sidebar toggle and the collapsed sidebar's New Chat button clickable.
    if (workspace) space.style.marginLeft = 'var(--dsh-windows-menu-start,48px)'
    else {
      space.textContent = document.title
      space.style.paddingInlineStart = '18px'
      space.style.alignSelf = 'stretch'
    }
    const actions = section('actions')
    function button(parent, action, label) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = action
      b.ariaLabel = b.title = label
      b.append(document.createElement('i'))
      b.onclick = async () => {
        await call(action)
        if (action === 'maximize') await sync()
      }
      parent.append(b)
      return b
    }
    button(actions, 'minimize', '最小化')
    const maximize = button(actions, 'maximize', '最大化')
    button(actions, 'close', '关闭')
    async function sync() {
      const { maximized, fullscreen } = await call('state')
      maximize.classList.toggle('restored', maximized)
      maximize.ariaLabel = maximize.title = maximized ? '还原' : '最大化'
      bar.hidden = fullscreen
      root.toggleAttribute('data-fullscreen', fullscreen)
    }
    let down
    space.onpointerdown = (e) => {
      if (e.button === 0) {
        down = [e.clientX, e.clientY]
        space.setPointerCapture(e.pointerId)
      }
    }
    space.onpointermove = (e) => {
      if (down && e.buttons === 1 && Math.hypot(e.clientX - down[0], e.clientY - down[1]) >= 3) {
        down = null
        void call('drag')
      }
    }
    space.onpointerup = space.onpointercancel = () => {
      down = null
    }
    space.ondblclick = () => call('maximize').then(sync)
    addEventListener('keydown', (e) => {
      if (e.altKey || e.metaKey || e.isComposing) return
      const key = e.key.toLowerCase()
      const action = e.ctrlKey ? { '+': 'larger', '=': 'larger', '-': 'smaller', '0': 'normal', r: 'reload' }[key]
        : key === 'f11' ? 'fullscreen' : undefined
      if (!action) return
      e.preventDefault()
      void call(action)
    })
    addEventListener('resize', sync)
    void sync()
  }
  // Set the mode before the upstream frame measures its initial sidebar.
  if (document.documentElement) {
    document.documentElement.dataset.windowsTitlebar = ''
    document.documentElement.style.setProperty('--dsh-windows-titlebar-height', '40px')
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true })
  else mount()
})()
