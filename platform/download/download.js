const labels = {win32:'Windows', darwin:'macOS', linux:'Linux（Debian / Ubuntu）'}
const cpu = {arm64:'ARM64', x64:'x64'}
function label(file) {
  return labels[file.platform] + ' · ' + (file.platform==='darwin' ? (file.arch==='arm64'?'Apple Silicon':'Intel') : cpu[file.arch])
}
async function device() {
  const ua = navigator.userAgent
  if (/Android|iPhone|iPad|iPod/i.test(ua) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)) return {}
  let hints
  try { hints = await navigator.userAgentData?.getHighEntropyValues(['architecture','bitness','platform']) } catch {}
  const os = hints?.platform || ua
  const platform = /Windows/i.test(os)?'win32':/Mac/i.test(os)?'darwin':/Linux/i.test(os)?'linux':undefined
  let arch
  if (hints?.bitness==='64') arch = {arm:'arm64',x86:'x64'}[hints.architecture]
  if (!arch && /aarch64|arm64/i.test(ua)) arch='arm64'
  if (!arch && platform==='linux' && /x86_64|amd64/i.test(ua)) arch='x64'
  return {platform, arch}
}
async function showDownloads() {
  const response = await fetch('latest.json',{cache:'no-store'})
  if (!response.ok) throw Error()
  const release = await response.json()
  const {platform,arch} = await device()
  const best = release.files.find(f=>f.platform===platform && f.arch===arch)
  document.querySelector('#status').textContent = '当前版本 '+release.version+'。'+(best?'已匹配本机系统与处理器。':platform?'请选择与你的处理器匹配的安装包。':'请选择使用 PiDash 的电脑系统。')
  if (best) {
    const link=document.querySelector('#recommended')
    link.href=best.url; link.textContent='下载 '+label(best); link.hidden=false
  }
  for (const file of [...release.files].sort((a,b)=>Number(b.platform===platform)-Number(a.platform===platform))) {
    const row=document.createElement('article'), link=document.createElement('a'), details=document.createElement('details'), summary=document.createElement('summary'), hash=document.createElement('code')
    link.href=file.url; link.textContent=label(file)
    row.append(link,' · '+Math.round(file.bytes/1048576)+' MiB')
    summary.textContent='SHA-256 校验值'; hash.textContent=file.sha256; details.append(summary,hash); row.append(details)
    document.querySelector('#files').append(row)
  }
}
showDownloads().catch(()=>{ document.querySelector('#status').textContent='暂时无法读取下载清单，请刷新重试。' })
