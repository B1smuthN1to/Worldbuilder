import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { preview } from './preview'

await preview()
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 460, height: 980 } })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(4000)
  await page.goto(pathToFileURL(resolve('preview.html')).toString())
  const btn = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const text = (s: string) => page.getByText(s, { exact: true })
  const shot = async (name: string) => {
    if (!process.env.WB_SCREENSHOTS) return
    await page.evaluate(() => document.fonts.ready)
    await page.locator('#drawer').screenshot({ path: `${process.env.WB_SCREENSHOTS}/${name}.png` })
  }
  const fit = async () => {
    assert(
      await page.locator('main').evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      'No horizontal overflow',
    )
  }
  await text('A shift in time?').waitFor()
  assert.equal(await page.evaluate(() => (window as any).demo.calls.length), 0)
  await shot('library')
  await btn('Switch to dark mode').click()
  assert.equal(await page.locator('#drawer > div').getAttribute('data-theme'), 'dark')
  await page.waitForTimeout(220)
  await shot('library-dark')
  await btn('Generate lore').click()
  await page.getByLabel('Time elapsed').waitFor()
  await shot('generate-dark')
  await btn('Back to world').click()
  await btn('Prompt and settings').click()
  await page.getByRole('button', { name: 'Dark', exact: true }).waitFor()
  assert.equal(
    await page.getByRole('button', { name: 'Dark', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  await shot('prompt-dark')
  await page.getByRole('button', { name: 'Auto', exact: true }).click()
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await page.waitForFunction(
    () => document.querySelector('#drawer > div')?.getAttribute('data-theme') === 'dark',
  )
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
  await page.getByRole('button', { name: 'Light', exact: true }).click()
  assert.equal(await page.locator('#drawer > div').getAttribute('data-theme'), 'light')
  await page.waitForTimeout(220)
  await btn('Back to world').click()
  console.log('✓ Dark mode header toggle, settings Appearance selector, and light switch work')

  await btn('Generate lore').click()
  await page.getByLabel('Time elapsed').waitFor()
  assert.equal(await page.getByLabel('Time elapsed').inputValue(), 'Three months later')
  await shot('generate')
  await page.getByLabel('Saved connection').selectOption('two')
  await btn('Browse models').click()
  await page.getByLabel('Available models').selectOption('alternate')
  await btn('Generate 3 entries').click()
  await text('3 entries added.').waitFor()
  assert.deepEqual(
    await page.evaluate(() => {
      const c = (window as any).demo.calls[0]
      return [c.connection_id, c.model, JSON.parse(c.messages[1].content).character.name]
    }),
    ['two', 'alternate', 'Mara'],
  )
  const output = await page.evaluate(() =>
    (window as any).demo.intercept([{ role: 'user', content: 'Mara turns.', __isChatHistory: true }]),
  )
  assert.equal(output.breakdown[0].messageIndex, 0)
  assert.match(output.messages[0].content, /The Bell Tax/)
  await btn('Undo batch').click()
  await text('The Winter of Two Rivers').waitFor()
  assert.equal(await text('The Bell Tax').count(), 0)
  console.log(
    '✓ Opening a generator is free; selected profile, model override, context, immediate injection and undo work',
  )

  await btn('Add entry').click()
  await btn('Characters').click()
  await page.getByLabel('Title').fill('Ivy')
  await page.getByLabel('Lore', { exact: true }).fill('Ivy is a lamp maker.')
  await page.getByLabel('Scene keywords').fill('firefly, lamp')
  await page.getByRole('switch', { name: 'Pin to prompt' }).click()
  await btn('Save entry').click()
  await text('Ivy').waitFor()
  await btn('Edit Ivy').click()
  await page.getByLabel('Title').fill('Ivy Reed')
  await btn('Save changes').click()
  await text('Ivy Reed').waitFor()
  await page.getByRole('switch', { name: 'Enable Ivy Reed' }).click()
  await page.waitForFunction(() => !(window as any).demo.worlds.get('worlds/valley.json').entries[0].enabled)
  await btn('Search entries').click()
  await page.getByLabel('Search lore').fill('firefly')
  assert.equal(await page.getByRole('article').count(), 1)
  await btn('Close search').click()
  await btn('Prompt and settings').click()
  await text('Prompt preview').waitFor()
  await shot('prompt')
  const [download] = await Promise.all([page.waitForEvent('download'), btn('Export').click()])
  const exported = await Bun.file(await download.path()).json()
  assert.equal(exported.entries.length, 7)
  assert.equal(exported.entries[0].enabled, false)
  assert.equal(exported.author, undefined)
  await page.getByRole('switch', { name: 'Inject lore into the prompt' }).click()
  await text('Prompt injection is paused.').waitFor()
  await btn('Back to world').click()
  await btn(/Prompt paused/).waitFor()
  console.log('✓ Manual creation, editing, search, pin, disable and global prompt pause work')

  const switchChat = (id: string) => page.getByLabel('Demo chat').selectOption(id)
  await switchChat('opening')
  await text('Begin a living history').waitFor()
  assert.equal(await text('Ivy Reed').count(), 0)
  await btn('Dismiss suggestion').click()
  await text('Begin a living history').waitFor({ state: 'detached' })
  await switchChat('')
  await text('Open a chat to begin').waitFor()
  await switchChat('valley')
  await text('Ivy Reed').waitFor()
  assert.equal(
    await page.getByRole('switch', { name: 'Enable Ivy Reed' }).getAttribute('aria-checked'),
    'false',
  )
  await btn('Generate lore').click()
  await page.getByLabel('Saved connection').waitFor()
  assert.equal(await page.getByLabel('Saved connection').inputValue(), 'two')
  assert.equal(await page.locator('#model').inputValue(), 'alternate')
  await page.evaluate(() => ((window as any).demo.broken = true))
  await btn('Generate 3 entries').click()
  await page.getByRole('alert').filter({ hasText: 'Nothing was added' }).waitFor()
  await btn('Dismiss error').click()
  await page.evaluate(() => {
    const demo = (window as any).demo
    demo.broken = false
    demo.delay = 700
  })
  await btn('Generate 3 entries').click()
  await btn('Stop').click()
  await page.getByRole('alert').filter({ hasText: 'Generation stopped' }).waitFor()
  await btn('Back to world').click()
  await page.evaluate(() => {
    ;(window as any).demo.transport = 300
  })
  await switchChat('opening')
  await switchChat('valley')
  await text('Ivy Reed').waitFor()
  await page.evaluate(() => {
    const d = (window as any).demo
    d.transport = 0
    d.remove()
  })
  assert.equal(await page.evaluate(() => (window as any).demo.listeners()), 0)
  assert.equal(await page.locator('main').count(), 0)
  await page.evaluate(() => (window as any).demo.mount())
  await text('Ivy Reed').waitFor()
  console.log(
    '✓ World isolation, stale navigation, cancellation, malformed results, teardown and rehydration work',
  )

  await page.setViewportSize({ width: 320, height: 640 })
  await fit()
  await shot('mobile')
  await btn('Switch to dark mode').click()
  await page.waitForTimeout(220)
  await fit()
  await shot('mobile-dark')
  await btn('Switch to light mode').click()

  await btn('Add entry').click()
  await fit()
  await shot('editor')
  await btn('Back to world').click()
  await btn('Generate lore').click()
  await fit()
  await shot('mobile-generator')
  await btn('Back to world').click()
  await switchChat('opening')
  await text('Your first page is blank').waitFor()
  assert.equal(await text('Begin a living history').count(), 0)
  await fit()
  await shot('empty')
  await page.evaluate(() => {
    const d = (window as any).demo
    d.turns.opening.push({ id: 'new', role: 'user', content: 'Two years later…' })
    d.signal('MESSAGE_SENT')
  })
  await text('A shift in time?').waitFor()
  assert.equal(await page.evaluate(() => (window as any).demo.calls.length), 3)
  await btn('Prompt and settings').click()
  await page.locator('input[type=file]').setInputFiles(await download.path())
  await btn('Merge entries').click()
  await text('7 entries added.').waitFor()
  await text('Ivy Reed').waitFor()
  console.log('✓ JSON download and confirmed import transfer only lore to a second chat')
  assert.deepEqual(errors, [])
  console.log(
    '✓ 320px drawer fits, dismissal persists, time skip prompts without model calls, no browser errors',
  )
} finally {
  await browser.close()
}
