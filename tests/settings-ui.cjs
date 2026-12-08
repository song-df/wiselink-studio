// Run with the packaged Node, the Resources directory (Windows: app directory),
// and a Playwright installation. Set STUDIO_TEST_BROWSER to the browser executable.
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { PassThrough, Writable } = require('node:stream')
const resources = resolve(process.argv[2])
const { desktop } = require(join(resources, 'app/desktop.cjs'))
const { chromium } = require(process.argv[3] || 'playwright')
const model = 'claude/fixture-model'

async function main() {
  const dir = await fs.mkdtemp(join(tmpdir(), 'studio-settings-'))
  const modules = join(resources, 'runtime/node_modules')
  const input = new PassThrough()
  const ready = Promise.withResolvers()
  const output = new Writable({ write(chunk, _, done) {
    const event = JSON.parse(chunk)
    if (event.type === 'workspace') ready.resolve(event.url)
    if (event.type === 'fatal' || event.type === 'state' && !event.state.busy) {
      ready.reject(Error(event.message || event.state.text))
    }
    done()
  } })
  const stop = desktop({ input, output, models: async () => [model],
    makeMember: () => ({ grant: async () => 'fixture', account: async () => ({ status: 'ready' }) }) })
  input.write(JSON.stringify({ type: 'init', root: join(dir, 'data'), cwd: join(dir, 'project'),
    cli: join(modules, '@deepseek-ai/dsh/lib/bin.js'), piCore: join(modules, '@earendil-works/pi-agent-core/dist/index.js') }) + '\n')
  let browser, page
  try {
    const url = await ready.promise
    browser = await chromium.launch({ executablePath: process.env.STUDIO_TEST_BROWSER })
    page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1200, height: 850 } })
    page.setDefaultTimeout(9000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (/slot entry crashed/.test(m.text())) errors.push(m.text()) })
    await page.goto(url)
    const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
    await button('继续').click()
    await page.getByRole('button', { name: /WiseLink 自动模型/ }).first().click()
    await page.getByRole('menuitem', { name: /模型.*WiseLink 自动模型/ }).click()
    await page.getByRole('menuitemradio', { name: model, exact: true }).click()
    await page.locator('button[aria-haspopup="menu"]').filter({ hasText: model }).waitFor()
    await button('设置').click()
    const dialog = page.getByRole('dialog', { name: '设置' })
    await button('模型', dialog).click()
    await dialog.getByText('查看会员模型', { exact: true }).click()
    await dialog.getByText(model, { exact: true }).waitFor()
    assert.equal(await dialog.getByRole('button', { name: /编辑 WiseLink 会员/ }).count(), 0)
    await button('添加模型提供商', dialog).click()
    await dialog.getByRole('tab', { name: '自定义模型 API' }).click()
    for (const [name, value] of Object.entries({ 'Provider ID': 'fixture', '显示名称': 'Fixture provider',
      'API 地址': 'http://127.0.0.1:1/v1', 'API 密钥': 'local-fixture-only' })) {
      await dialog.getByRole('textbox', { name, exact: true }).fill(value)
    }
    await button('添加模型', dialog).click()
    await dialog.getByRole('textbox', { name: '模型 ID 1' }).fill('fixture-model')
    await button('创建提供商', dialog).click()
    await dialog.getByRole('button', { name: /编辑 Fixture provider/ }).waitFor()
    await button('关闭', dialog).click()
    await button('设置').click()
    await button('模型', dialog).click()
    await dialog.getByRole('button', { name: /编辑 Fixture provider/ }).click()
    await dialog.getByText('fixture-model', { exact: true }).waitFor()
    console.log('PASS membership catalog and custom model provider create, save, reopen')

    await button('插件管理', dialog).click()
    const items = ['subagent', 'web-search', 'agent-loop', 'shell']
    for (const id of items) {
      await page.locator('[data-plugin-item="' + id + '"] button').first().click()
      const detail = page.locator('[data-plugin-item-detail="' + id + '"]')
      await detail.locator('[data-plugin-config]').waitFor()
      if (id !== 'web-search') {
        const field = detail.getByRole('textbox').first()
        const value = { subagent: '2', 'agent-loop': '5', shell: '65000' }[id]
        await field.fill(value)
        await button('保存', detail).click()
        await detail.locator('button:disabled').filter({ hasText: /^保存$/ }).waitFor()
        await button('返回插件', detail).click()
        await page.locator('[data-plugin-item="' + id + '"] button').first().click()
        assert.equal(await field.inputValue(), value)
      } else {
        await detail.getByRole('button', { name: /网页搜索提供方/ }).click()
        await page.keyboard.press('Escape')
        await detail.getByRole('button', { name: /网页获取提供方/ }).click()
        await page.keyboard.press('Escape')
      }
      await button('返回插件', detail).click()
    }
    assert.equal(await page.locator('[data-client-sync-failure]').count(), 0)
    console.log('PASS all four built-in plugin pages, settings persistence and provider menus')

    const packages = await page.locator('[data-plugin-package]').evaluateAll(
      rows => rows.map(row => row.dataset.pluginPackage))
    for (const pkg of packages) {
      await page.locator('[data-plugin-package="' + pkg + '"] button').first().click()
      const detail = page.locator('[data-plugin-detail="' + pkg + '"]')
      await detail.getByRole('heading').first().waitFor()
      await button('返回插件', detail).click()
    }
    console.log('PASS opening all ' + packages.length + ' bundled plugin cards on the main page')

    const speechPrompt = page.getByRole('dialog', { name: /语音识别|本地识别|云端识别/ })
    await page.addLocatorHandler(speechPrompt, () => button('取消', speechPrompt).click())
    for (const name of ['dsh-experimental-voice-input-bundle', 'dsh-read-aloud-bundle']) {
      const pkg = '@deepseek-ai/' + name
      const card = page.locator('[data-plugin-package="' + pkg + '"]')
      await card.getByRole('switch').click()
      await page.locator('[data-plugin-package="' + pkg + '"][data-plugin-status="running"]').waitFor()
      await card.getByRole('button').first().click()
      const detail = page.locator('[data-plugin-detail="' + pkg + '"]')
      await detail.locator('[data-slot="plugins.bundle.config"]').waitFor()
      assert.equal(await page.locator('[data-client-sync-failure]').count(), 0)
      await button('返回插件', detail).click()
      await card.getByRole('switch').click()
      await page.locator('[data-plugin-package="' + pkg + '"][data-plugin-status="disabled"]').waitFor()
    }
    console.log('PASS enabling, opening and disabling both speech plugins')

    const plugin = join(dir, 'fixture-plugin')
    await fs.mkdir(plugin)
    await fs.writeFile(join(plugin, 'package.json'), JSON.stringify({ name: 'studio-fixture-plugin',
      version: '1.0.0', dsh: { bundle: { patch: './cordis.patch.yml' } } }))
    await fs.writeFile(join(plugin, 'cordis.patch.yml'), '[]\n')
    await button('添加插件').click()
    const install = page.getByRole('dialog', { name: '添加插件' })
    await install.getByRole('textbox').fill(plugin)
    await button('安装', install).click()
    const installed = page.locator('[data-plugin-package="studio-fixture-plugin"]')
    await button('立即启用').waitFor({ timeout: 60000 })
    await button('立即启用').click()
    await page.locator('[data-plugin-package="studio-fixture-plugin"][data-plugin-status="running"]').waitFor()
    await page.reload()
    await button('插件').click()
    await installed.getByRole('button').first().click()
    await page.getByRole('heading', { name: 'studio-fixture-plugin' }).waitFor()
    assert.equal(await page.locator('[data-client-sync-failure]').count(), 0)
    assert.deepEqual(errors, [])
    console.log('PASS installing and reopening a local plugin with the packaged Node and pnpm')
  } catch (error) {
    if (page) console.error((await page.locator('body').innerText()).slice(-1600))
    throw error
  } finally {
    await browser?.close()
    stop()
    input.end()
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
