const feed = 'https://t.wiselink.cc/pidash/latest.json'
const downloadPage = 'https://t.wiselink.cc/pidash/'
const current = require('./package.json').version

function available(release, installed, platform, arch) {
  if (!/^\d+\.\d+\.\d+$/.test(release?.version)) return false
  const newer = release.version.split('.').map(Number)
  const existing = installed.split('.').map(Number)
  const difference = newer.findIndex((v, i) => v !== existing[i])
  return difference >= 0 && newer[difference] > existing[difference] &&
    release.files?.some(file => file.platform === platform && file.arch === arch)
}

function watchUpdates(notify) {
  let announced, stopped = false
  async function check() {
    try {
      const response = await fetch(feed, { signal: AbortSignal.timeout(8000), redirect: 'error', cache: 'no-store' })
      if (!response.ok) return
      const release = await response.json()
      if (!stopped && release.version !== announced && available(release, current, process.platform, process.arch)) {
        announced = release.version
        notify(release.version)
      }
    } catch { /* Offline clients retry on the next scheduled check. */ }
  }
  void check()
  const timer = setInterval(check, 6 * 3600_000)
  timer.unref()
  return () => { stopped = true; clearInterval(timer) }
}
module.exports = { available, watchUpdates, downloadPage }
