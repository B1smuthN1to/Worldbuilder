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

  const search = page.getByRole('searchbox', { name: 'Search lore' })
  const status = page.getByLabel('Filter by status')
  await text('Time skip').waitFor()
  assert.equal(await page.evaluate(() => (window as any).demo.calls.length), 0)
  // Auto mode detects preview.html's dark #193c34 body background automatically!
  assert.equal(await page.locator('#drawer > div').getAttribute('data-theme'), 'dark')
  await btn('Switch to light mode').click()
  assert.equal(await page.locator('#drawer > div').getAttribute('data-theme'), 'light')
  await page.waitForTimeout(220)
  await shot('library')
  // 1. Verify wheel scrolling works directly inside the interface in fixed-height self-scroll mode
  const box = await page.locator('article').first().boundingBox()
  assert(box, 'Expected visible card')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 400)
  await page.waitForTimeout(120)
  assert.ok(
    (await page.locator('main').evaluate((m) => m.scrollTop)) > 100,
    'Self-scroll container should scroll when wheel is used inside a card',
  )
  await page.locator('main').evaluate((m) => m.scrollTo(0, 0))

  // 2. Simulate real Lumiverse .panelContent (outer overflow-y: auto + auto-height tab.root) and verify wheel inside card scrolls it!
  await page.evaluate(() => {
    const drawer = document.getElementById('drawer')!
    drawer.style.overflowY = 'auto'
    drawer.style.overflowX = 'hidden'
    drawer.style.padding = '12px'
    window.dispatchEvent(new Event('resize'))
  })
  await page.waitForFunction(
    () => document.querySelector('#drawer > div')?.getAttribute('data-scroll') === 'host',
  )
  const boxHost = await page.locator('article').first().boundingBox()
  assert(boxHost, 'Expected visible card in host scroll mode')
  await page.mouse.move(boxHost.x + boxHost.width / 2, boxHost.y + boxHost.height / 2)
  await page.mouse.wheel(0, 500)
  await page.waitForTimeout(120)
  assert.ok(
    (await page.locator('#drawer').evaluate((d) => d.scrollTop)) > 150,
    'Lumiverse .panelContent should scroll when wheel is used directly over Worldbuilder UI',
  )
  // Restore preview frame styling for screenshots
  await page.evaluate(() => {
    const drawer = document.getElementById('drawer')!
    drawer.scrollTo(0, 0)
    drawer.style.overflowY = ''
    drawer.style.overflowX = ''
    drawer.style.padding = ''
    window.dispatchEvent(new Event('resize'))
  })
  await page.waitForFunction(
    () => document.querySelector('#drawer > div')?.getAttribute('data-scroll') === 'self',
  )
  console.log('✓ Wheel scrolling works inside UI for both Lumiverse .panelContent and self-scroll containers')

  // Dark mode + Auto host detection
  await btn('Switch to dark mode').click()
  assert.equal(await page.locator('#drawer > div').getAttribute('data-theme'), 'dark')
  await page.waitForTimeout(220)
  await shot('library-dark')
  await btn('Generate lore').click()
  await text('Storyteller · sample-model').waitFor()
  assert.equal(await page.getByLabel('Saved connection').isVisible(), false)
  assert.equal(await page.getByLabel('Time elapsed').inputValue(), 'Three months later')
  await shot('generate-dark')
  await btn('Back to world').click()
  await btn('Prompt and settings').click()
  await page.getByRole('button', { name: 'Dark', exact: true }).waitFor()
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
  // Test native World Book export in Settings: append to attached card book + duplicate skip + create & attach new book
  await text('Export to Lumiverse World Book').click()
  await btn(/Add 6 entries to World Book/).click()
  await page.getByText(/Added 6 entries to “Vale Lorebook”/).waitFor()
  await btn(/Add 6 entries to World Book/).click()
  await page.getByText(/Added 0 entries to “Vale Lorebook” \(6 duplicates skipped\)/).waitFor()
  await btn('Create new book').click()
  await btn(/Create World Book \(6 entries\)/).click()
  await page
    .getByText(/Created “Worldbuilder · The Amber Vale” with 6 entries and attached it to Mara/)
    .waitFor()
  assert.equal(await page.evaluate(() => (window as any).demo.books.length), 2)
  await btn('Back to world').click()
  console.log('✓ Dark mode, Auto host detection, and native World Book export work')

  // Combined search, status and category survive navigation and scope both creation routes.
  await search.fill('winter')
  assert.equal(await page.getByRole('article').count(), 2)
  await status.selectOption('pinned')
  await btn('History 1').click()
  await text('1 of 6').waitFor()
  await btn('Group by era timeline').click()
  assert.equal(await page.locator('.era-chip').count(), 0)
  await btn('Generate lore').click()
  await btn('Generate 1 entry').waitFor()
  assert.equal(await btn('History').getAttribute('aria-pressed'), 'true')
  assert.equal(await btn('Characters').getAttribute('aria-pressed'), 'false')
  await btn('History').click()
  await btn('Select at least one category').click()
  assert.equal(await btn('History').evaluate((button) => button.matches(':focus')), true)
  assert.equal(await btn('Generate 0 entries').isDisabled(), true)
  await btn('Back to world').click()
  assert.equal(await status.inputValue(), 'pinned')
  assert.equal(await search.inputValue(), 'winter')
  assert.equal(await btn('History 1').getAttribute('aria-pressed'), 'true')
  await btn('Switch to list view').click()
  await btn('Add entry').click()
  assert.equal(await btn('History').getAttribute('aria-pressed'), 'true')
  await btn('Back to world').click()

  // Preview is local to the library, not a second navigation to Settings. A hidden match can be reached.
  await btn(/Prompt on/).click()
  assert.equal(await btn(/Prompt on/).getAttribute('aria-expanded'), 'true')
  await text('Read the inserted text').click()
  await page.getByText(/Worldbuilder · Living history/).waitFor()
  await text('Read the inserted text').click()
  await btn('Jump to The Copper Wardens').click()
  await page.locator('article.focused .read:focus').waitFor()
  assert.equal(await btn('The Copper Wardens').getAttribute('aria-expanded'), 'true')
  assert.equal(await btn(/Prompt on/).getAttribute('aria-expanded'), 'false')
  assert.equal(await page.getByRole('article').count(), 6)
  await btn('The Copper Wardens').click()
  console.log('✓ Filters and timeline survive Back; inline prompt preview jumps to hidden matches')

  // Test cross-links, backlinks, timeline, per-entry generation exclusion, bulk actions, weave, reroll & duplicate
  await btn(/^Mara Venn, the Ferrymaker/).click()
  await btn('Weave from this').waitFor()
  // Cross-link inside Mara's card to "Winter of Two Rivers" + Backlink from "The Copper Wardens"
  await page
    .getByRole('button', { name: /The Copper Wardens/ })
    .first()
    .click()
  await btn('Exclude The Copper Wardens from lore generation').click()
  await status.selectOption('excluded')
  assert.equal(await page.getByRole('article').count(), 1)
  await search.fill('no-match')
  await text('No matching entries').waitFor()
  await btn('Clear filters').click()
  assert.equal(await status.inputValue(), 'all')
  assert.equal(await search.inputValue(), '')
  // Timeline view
  await btn('Group by era timeline').click()
  await page.getByRole('heading', { name: /Before the opening/ }).waitFor()
  await page.getByRole('heading', { name: /Three months later/ }).waitFor()
  await btn('Switch to list view').click()
  // Bulk actions
  await btn('Bulk actions').click()
  await page.locator('.bulk-bar').getByRole('button', { name: 'Include in gen', exact: true }).click()
  await text('Updated 6 entries.').waitFor()
  await btn('Close bulk actions').click()
  // Reroll & Undo reroll
  await btn(/^The Winter of Two Rivers/).click()
  await btn('Reroll').first().click()
  await text('Entry rerolled.').waitFor()
  await btn('Undo reroll').click()
  await text('Previous entry restored.').waitFor()
  // Weave from entry + Thinking + Sparks + Token/context limits + newInGeneration toggle
  await btn('Weave from this').first().click()
  await text('Weaving from The Winter of Two Rivers').waitFor()
  await text('Storyteller · sample-model').waitFor()
  await shot('generate')
  await btn('Detach anchor entry').click()
  const brief = page.getByLabel('Which detail in this scene deserves a past?')
  assert.equal(await brief.inputValue(), '')
  await text('Idea sparks').click()
  await btn('Shuffle').click()
  await page.locator('.spark').first().click()
  assert.notEqual(await brief.inputValue(), '')
  await text('Writing model').click()
  await page.getByLabel('Saved connection').selectOption('two')
  await btn('Browse models').click()
  await page.getByLabel('Available models').selectOption('alternate')
  assert.equal(await page.locator('input#model').count(), 0)
  await btn('Enter model ID').click()
  assert.equal(await page.locator('input#model').inputValue(), 'alternate')
  await page.getByLabel('Thinking effort').selectOption('xhigh')
  // Navigate away and back WITHOUT generating to verify connection/model/thinking stayed saved!
  await btn('Back to world').click()
  await btn('Generate lore').click()
  await text('Writing model').click()
  await page.locator('#model').waitFor()
  assert.equal(await page.getByLabel('Saved connection').inputValue(), 'two')
  assert.equal(await page.locator('#model').inputValue(), 'alternate')
  assert.equal(await page.getByLabel('Thinking effort').inputValue(), 'xhigh')
  await page.getByLabel('Thinking effort').selectOption('max')
  // Verify typing a custom model and IMMEDIATELY changing Thinking effort preserves BOTH without dropping the debounce!
  await page.locator('#model').fill('fast-typed-model')
  await page.getByLabel('Thinking effort').selectOption('max')
  await btn('Back to world').click()
  await btn(/^The Winter of Two Rivers/).click()
  await btn('Weave from this').first().click()
  await text('Weaving from The Winter of Two Rivers').waitFor()
  await text('New entries will anchor to this history entry.').waitFor()
  await text('Writing model').click()
  await page.locator('#model').waitFor()
  assert.equal(await page.locator('#model').inputValue(), 'fast-typed-model')
  assert.equal(await page.getByLabel('Thinking effort').inputValue(), 'max')
  await page.locator('#model').fill('alternate')
  await page.getByLabel('Thinking effort').selectOption('low')
  await page.getByText('Token & context limits').click()
  const tokInput = page.locator('#max-tokens')
  await tokInput.fill('25')
  await text('Token & context limits').click()
  assert.equal(await btn('Generate 3 entries').isDisabled(), true)
  await btn('Review max output tokens').click()
  await page.locator('#max-tokens:focus').waitFor()
  await tokInput.fill('')
  await tokInput.fill('1000')
  assert.equal(await tokInput.inputValue(), '1000')
  assert.equal(await btn('Generate 3 entries').isDisabled(), false)
  await page.getByRole('button', { name: '8k', exact: true }).click()
  assert.equal(await tokInput.inputValue(), '8192')
  await page
    .getByRole('group', { name: 'Entries per category presets' })
    .getByRole('button', { name: '100', exact: true })
    .click()
  assert.equal(await page.locator('#per-category').inputValue(), '100')
  await page.getByText(/300 entries total/).waitFor()
  await page
    .getByRole('group', { name: 'Entries per category presets' })
    .getByRole('button', { name: '1', exact: true })
    .click()
  await page.getByRole('button', { name: '500 · Chronicle', exact: true }).click()
  assert.equal(await page.locator('#entry-tokens').inputValue(), '500')
  await page.getByLabel('Length enforcement').selectOption('enforce')
  await page.getByRole('button', { name: '250 · Rich', exact: true }).click()
  await page.getByLabel('Length enforcement').selectOption('around')
  await page.getByRole('switch', { name: 'Include new entries in future generation' }).click()
  await text('Writing preset & rules').click()
  await btn('+ Add rule').click()
  await btn('Regex').click()
  await page.getByLabel('Find pattern').fill('(')
  await text('Writing preset & rules').click()
  await btn('Review invalid prompt rule').click()
  await page.locator('[aria-label="Find pattern"]:focus').waitFor()
  await btn('Remove rule').click()
  await text('Story context').click()
  await page.getByRole('switch', { name: 'Card greeting, examples & tags' }).click()
  await page.getByRole('switch', { name: 'Lumiverse World Books' }).click()
  await btn('Generate 3 entries').click()
  await text('3 entries added.').waitFor()
  assert.deepEqual(
    await page.evaluate(() => {
      const c = (window as any).demo.calls.at(-1)
      const w = (window as any).demo.worlds.get('worlds/valley.json')
      return [
        c.connection_id,
        c.model,
        c.parameters.max_tokens,
        c.reasoning?.effort,
        JSON.parse(c.messages[1].content).anchorEntry?.title,
        w.entries[0].inGeneration,
        Boolean(JSON.parse(c.messages[1].content).characterExtras?.firstGreeting),
        JSON.parse(c.messages[1].content).worldBookLore?.[0]?.title,
      ]
    }),
    ['two', 'alternate', 8192, 'low', 'The Winter of Two Rivers', false, true, 'The Old Bell'],
  )
  const output = await page.evaluate(() =>
    (window as any).demo.intercept([{ role: 'user', content: 'Mara turns.', __isChatHistory: true }]),
  )
  assert.equal(output.breakdown[0].messageIndex, 0)
  assert.match(output.messages[0].content, /The Bell Tax/)
  await btn('Undo batch').click()
  assert.equal(await text('The Bell Tax').count(), 0)
  console.log(
    '✓ Cross-links, timeline, bulk, weave, thinking, token limits, reroll/undo, and gen-exclusion work',
  )

  // A folder is independent of categories. Bulk moves affect only the current results.
  await btn('New folder').click()
  await page.getByLabel('Folder name').fill('River folk')
  await btn('Teal').click()
  await btn('Create folder').click()
  await btn('River folk 0').waitFor()
  await search.fill('winter')
  await btn('Bulk actions').click()
  await page.getByLabel('Move visible entries to').selectOption({ label: 'River folk' })
  await btn('Move 2').click()
  await btn('River folk 2').waitFor()
  await btn('Close bulk actions').click()
  await btn('Clear filters').click()
  assert.equal(await page.locator('article .folder-tag').count(), 2)
  await btn('River folk 2').click()
  assert.equal(await page.getByRole('article').count(), 2)
  await btn('Edit folder River folk').click()
  assert.equal(await btn('Teal').getAttribute('aria-pressed'), 'true')
  await page.getByLabel('Folder name').fill('River legends')
  await page.locator('input[type=color]').fill('#9160cd')
  await btn('Save changes').click()
  await btn('River legends 2').waitFor()
  assert.equal(await btn('River legends 2').getAttribute('aria-pressed'), 'true')
  await btn('Generate lore').click()
  await page
    .getByLabel('Folder for new entries')
    .locator('option:checked')
    .filter({ hasText: 'River legends' })
    .waitFor({ state: 'attached' })
  await btn('Back to world').click()
  console.log('✓ Create, bulk file, filter, rename, recolor, and preselect a generation folder')

  // Manual entry creation, editing, search, prompt pause
  await btn('Add entry').click()
  await btn('Characters').click()
  assert.equal(await page.locator('main select option:checked').textContent(), 'River legends')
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
  await search.fill('firefly')
  assert.equal(await page.getByRole('article').count(), 1)
  await btn('Clear filters').click()
  await btn('Prompt and settings').click()
  await text('Prompt preview').waitFor()
  await shot('prompt')
  const [download] = await Promise.all([page.waitForEvent('download'), btn('Export').click()])
  const exported = await Bun.file(await download.path()).json()
  assert.equal(exported.entries.length, 7)
  assert.equal(exported.entries[0].enabled, false)
  assert.equal(exported.folders[0].color, '#9160cd')
  assert.equal(exported.entries[0].folderId, exported.folders[0].id)
  assert.equal(exported.author, undefined)
  await page.getByRole('switch', { name: 'Inject lore into the prompt' }).click()
  await text('Prompt injection is paused.').waitFor()
  await btn('Back to world').click()
  await btn(/Prompt paused/).waitFor()
  console.log('✓ Manual creation, editing, search, pin, disable, JSON export, and prompt pause work')

  // Chat switching, cancellation, teardown, mobile 320px fit
  const switchChat = (id: string) => page.getByLabel('Demo chat').selectOption(id)
  await switchChat('opening')
  await text('Build a past for this opening scene.').waitFor()
  assert.equal(await text('Ivy Reed').count(), 0)
  assert.equal(await search.count(), 0)
  assert.equal(await status.count(), 0)
  await btn('Dismiss suggestion').click()
  await text('Build a past for this opening scene.').waitFor({ state: 'detached' })
  await switchChat('')
  await text('Open a chat to begin').waitFor()
  await switchChat('valley')
  await text('Ivy Reed').waitFor()
  await btn('Generate lore').click()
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
  await btn('The Reed Choir').click()
  await btn('Reroll').click()
  await text('Rerolling entry…').waitFor()
  await btn('Stop').click()
  await page.getByRole('alert').filter({ hasText: 'Generation stopped' }).waitFor()
  await btn('The Reed Choir').waitFor()
  await page.evaluate(() => {
    const d = (window as any).demo
    d.transport = 0
    d.remove()
  })
  assert.equal(await page.evaluate(() => (window as any).demo.listeners()), 0)
  assert.equal(await page.locator('main').count(), 0)
  await page.evaluate(() => (window as any).demo.mount())
  await text('Ivy Reed').waitFor()

  await page.setViewportSize({ width: 320, height: 640 })
  await fit()
  await shot('mobile')
  await btn('Switch to dark mode').click()
  await page.waitForTimeout(220)
  await fit()
  await shot('mobile-dark')
  await status.selectOption('excluded')
  await fit()
  await btn('Clear filters').click()
  await btn('Switch to light mode').click()
  await btn('Add entry').click()
  await fit()
  await shot('editor')
  await btn('Back to world').click()
  await btn('Generate lore').click()
  await fit()
  await shot('mobile-generator')
  for (const label of [
    'Writing model',
    'Idea sparks',
    'Story context',
    'Token & context limits',
    'Writing preset & rules',
  ]) {
    await text(label).click()
  }
  await fit()
  await btn('Back to world').click()
  await switchChat('opening')
  await text('Your first page is blank').waitFor()
  await fit()
  await btn('Prompt and settings').click()
  await page.locator('input[type=file]').setInputFiles(await download.path())
  await btn('Merge entries').click()
  await text('7 entries added.').waitFor()
  await text('Ivy Reed').waitFor()

  await btn('River legends 3').click()
  assert.equal(await page.getByRole('article').count(), 3)
  await fit()
  await btn('Edit Ivy Reed').click()
  await page.getByLabel('Folder', { exact: true }).selectOption('')
  await btn('Save changes').click()
  await btn('River legends 2').waitFor()
  assert.equal(await btn('Unfiled 5').getAttribute('aria-pressed'), 'true')
  await btn('River legends 2').click()
  await btn('Edit folder River legends').click()
  await fit()
  await btn('Delete folder').click()
  await btn('Keep folder').click()
  await btn('Delete folder').click()
  await btn('Delete folder').click()
  await text('Ivy Reed').waitFor()
  assert.equal(await page.getByRole('article').count(), 7)
  assert.equal(await page.locator('.folder-tag').count(), 0)
  console.log('✓ Imported folder assignments survive, and deleting a folder keeps all seven entries')

  // Pins beyond the compact preview remain available, including in the full inserted text.
  await page.evaluate(() => {
    const demo = (window as any).demo
    const world = demo.worlds.get('worlds/opening.json')
    for (const entry of world.entries) entry.pinned = entry.enabled = true
    world.prefs.inject = true
    demo.signal('CHAT_CHANGED')
  })
  await btn(/Prompt on · 7 in scene/).click()
  const matches = page.getByRole('region', { name: 'Prompt preview' }).getByRole('button')
  assert.equal(await matches.count(), 6)
  await text('Read the inserted text').click()
  await page.locator('.prompt-preview .prose').filter({ hasText: 'The Reed Choir' }).waitFor()
  await text('1 more entry').click()
  assert.equal(await matches.count(), 7)
  await fit()
  assert.deepEqual(errors, [])
  console.log('✓ 320px drawer fits in light/dark, cancellation, teardown, import, and zero browser errors')
} finally {
  await browser.close()
}
