;(() => {
  const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args)
  if (location.pathname === '/member.html' && ['localhost', 'tauri.localhost'].includes(location.hostname)) {
    window.member = {
      action: (action) => invoke('member_action', { action }),
      listen: (fn) => addEventListener('wls-member', (e) => fn(e.detail)),
    }
  } else if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
    window.wiseLinkAccount = { read: () => invoke('account') }
  }
})()
