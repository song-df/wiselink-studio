const { contextBridge, ipcRenderer } = require('electron')
if (location.protocol === 'file:' && location.pathname.endsWith('/member.html')) {
  contextBridge.exposeInMainWorld('member', {
    action: name => ipcRenderer.invoke('studio:membership',name),
    listen: fn => ipcRenderer.on('studio:member-state', (_event,state)=>fn(state))
  })
}
if (process.isMainFrame && location.protocol === 'http:' && location.hostname === '127.0.0.1') {
  contextBridge.exposeInMainWorld('wiseLinkAccount', {
    read: () => ipcRenderer.invoke('studio:account'),
  })
}
