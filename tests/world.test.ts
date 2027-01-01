import { expect, test } from 'bun:test'
import type { CharacterDTO, LlmMessageDTO } from 'lumiverse-spindle-types'
import { inject, recall } from '../src/recall'
import { suggest } from '../src/moments'
import { generationMessages, planNextWave, rerollMessages } from '../src/generation'
import { findBacklinks, findSegments } from '../src/links'
import { draft, emptyWorld, parseEntries, readBrief, readStored, type Entry, type Brief } from '../src/world'

const ivy: Entry = {
  category: 'characters',
  title: 'Ivy Reed',
  text: 'She keeps the lighthouse above the Copper Society.',
  keywords: ['Ivy', '灯台'],
  enabled: true,
  pinned: false,
  inGeneration: true,
  era: 'Before the opening',
  id: '1',
  origin: 'manual',
}
const town: Entry = {
  ...ivy,
  category: 'groups',
  title: 'Copper Society',
  keywords: ['guild hall'],
  id: '2',
  text: 'The old guild.',
}
const flood: Entry = {
  ...ivy,
  category: 'history',
  title: 'The flooding',
  keywords: ['water'],
  pinned: true,
  id: '3',
  text: 'A flood.',
}
const excludedFromGen: Entry = {
  ...town,
  title: 'Private Note',
  keywords: ['private'],
  text: 'Do not feed to generator.',
  id: '4',
  enabled: true,
  pinned: false,
  inGeneration: false,
}
const secret: Entry = {
  ...town,
  title: 'Hidden Canon',
  text: 'Never reveal to chat.',
  id: '5',
  enabled: false,
  pinned: true,
  inGeneration: true,
}
const world = { ...emptyWorld(), entries: [ivy, town, flood, excludedFromGen, secret] }
const brief: Brief = {
  ...world.author,
  connection: 'main',
  moment: 'skip',
  elapsed: 'a year',
  era: '',
  categories: ['characters'],
  perCategory: 1,
  focus: 'The river',
  tone: 'Quiet coastal mystery',
  customPreset: '',
  presetRules: [],
}
const turn = (content: string) => ({ role: 'user', id: '1', content })

test('opening, skip cues, dismissal and hidden turns are distinct', () => {
  expect(suggest([], false, '')?.kind).toBe('opening')
  expect(suggest([], false, 'opening')).toBeNull()
  expect(suggest([turn('we’ll meet next week')], true, '')).toBeNull()
  expect(suggest([turn('Three years ago I met her.')], true, '')).toBeNull()
  expect(suggest([{ ...turn('One week later'), hidden: true }], true, '')).toBeNull()
  for (const phrase of [
    'Two months later',
    'Time skip: 5 years',
    'A decade has passed',
    'The following winter',
    'Three days pass',
  ]) {
    const t = turn(`*${phrase}.*`)
    const result = suggest([t], true, '')!
    expect(result).toMatchObject({ kind: 'skip', elapsed: phrase })
    expect(suggest([t], true, result.key)).toBeNull()
    expect(suggest([{ ...t, id: 'new' }], true, result.key)?.kind).toBe('skip')
  }
})

test('pinned entries are extra, disabled and unrelated entries stay out, matches use word boundaries', () => {
  expect(recall(world, ['privy', 'a hallway'])).toEqual([{ id: '3', reason: 'Pinned' }])
  expect(recall(world, ['At the GUILD-HALL!', 'Ivy’s at the inn.']).map((m) => m.id)).toEqual(['3', '1', '2'])
  expect(recall(world, ['灯台']).map((m) => m.id)).toEqual(['3', '1'])
  const prefs = { ...world.prefs, matches: 1, lookback: 2 }
  expect(recall({ ...world, prefs }, ['Ivy', 'Copper'])).toHaveLength(2)
  expect(recall({ ...world, prefs }, ['Ivy', 'One', 'Two'])).toHaveLength(1)
  expect(recall({ ...world, prefs: { ...prefs, inject: false } }, ['Ivy'])).toEqual([])
})

test('inject before marked history; ignore preset, multimodal noise, and world-info triggers', () => {
  const messages: LlmMessageDTO[] = [
    { role: 'system', content: 'Speak of the Copper Society.' },
    { role: 'user', content: 'guild hall' },
    {
      role: 'user',
      content: [
        { type: 'image', data: 'Copper', mime_type: 'image/png' },
        { type: 'text', text: 'Ivy' },
      ],
      __isChatHistory: true,
      sourceMessageId: 'm1',
    },
    { role: 'assistant', content: 'Certainly', partial: true },
  ]
  const result = inject(world, messages)
  if (Array.isArray(result)) throw new Error('Expected injection')
  expect(result.breakdown?.[0]?.messageIndex).toBe(2)
  expect(result.messages[2].content).toContain('Ivy Reed')
  expect(result.messages[2].content).toContain('A flood.')
  expect(result.messages[2].content).not.toContain('The old guild.')
  expect(result.messages[2].content).not.toContain(secret.text)
  expect(result.messages[3]).toBe(messages[2])
  expect(result.messages[4]).toBe(messages[3])
  expect(inject(world, result.messages)).toBe(result.messages)
  const plain = [{ role: 'system' as const, content: 'Ivy' }]
  expect(inject({ ...world, entries: [ivy] }, plain)).toBe(plain)
})

test('generation respects inGeneration flag, includeLore, custom context limits, tone, preset, and seed weaving', () => {
  const card = {
    name: 'Mara',
    description: 'A'.repeat(2000),
    personality: 'B'.repeat(1000),
    scenario: 'C'.repeat(1000),
    system_prompt: 'Secret',
    creator_notes: 'Private',
  } as CharacterDTO
  const turns = [
    turn('First turn'),
    turn('Second turn'),
    turn('Third turn'),
    { ...turn('Hidden'), hidden: true },
  ]
  const [system, user] = generationMessages(
    world,
    {
      ...brief,
      contextTurns: 2,
      turnTokens: 50,
      cardTokens: 125,
      seedId: ivy.id,
      customPreset: 'My custom worldbuilding instructions.',
    },
    turns,
    card,
  )
  expect(system.content).toContain('My custom worldbuilding instructions.')
  expect(system.content).toContain('Quiet coastal mystery')
  expect(system.content).toContain('Anchor entry: Build directly around "Ivy Reed"')
  const parsed = JSON.parse(String(user.content))
  expect(parsed.anchorEntry.title).toBe('Ivy Reed')
  expect(parsed.recentTurns).toHaveLength(2)
  expect(parsed.recentTurns[0].text).toBe('Second turn')
  expect(parsed.character.description.length).toBeLessThanOrEqual(260)
  // excludedFromGen (inGeneration: false) must NOT appear, while hidden GM canon (inGeneration: true) DOES appear!
  const loreTitles = parsed.establishedLore.map((e: any) => e.title)
  expect(loreTitles).not.toContain('Private Note')
  expect(loreTitles).toContain('Hidden Canon')
  expect(user.content).not.toMatch(/Secret|Private Note/)
  expect(parsed.recentTurns.some((t: any) => t.text === 'Hidden')).toBe(false)

  // When includeLore is false, establishedLore is empty (but seed anchor still works!)
  const [, noLoreUser] = generationMessages(
    world,
    { ...brief, includeLore: false, seedId: ivy.id },
    turns,
    card,
  )
  const parsedNoLore = JSON.parse(String(noLoreUser.content))
  expect(parsedNoLore.establishedLore).toEqual([])
  expect(parsedNoLore.anchorEntry.title).toBe('Ivy Reed')

  // Capture canon mode and rerollMessages
  const [capSystem] = generationMessages(world, { ...brief, moment: 'capture' }, turns, card)
  expect(capSystem.content).toContain('Extract canon directly from the recent conversation')
  const [rerollSystem, rerollUser] = rerollMessages(world, ivy, world.author, turns, card)
  expect(rerollSystem.content).toContain('Write exactly 1 fresh replacement entry')
  expect(rerollUser.content).toContain('replacedDraft')
})

test('cross-links and backlinks match whole words safely', () => {
  const segs = findSegments(ivy, [ivy, town, flood])
  expect(segs.some((s) => s.targetId === town.id && s.text === 'Copper Society')).toBe(true)
  expect(findBacklinks(town, [ivy, town, flood]).map((e) => e.id)).toEqual([ivy.id])
})

test('legacy v1.0 stored worlds upgrade seamlessly with default v2.0 fields', () => {
  const legacy = {
    version: 1,
    revision: 3,
    dismissed: '',
    prefs: { inject: true, suggest: true, lookback: 6, matches: 6 },
    author: { connection: 'c1', model: '', freedom: 'balanced', recent: true, character: true },
    entries: [
      {
        id: 'old-1',
        category: 'history',
        title: 'Old Event',
        text: 'Happened before v2.',
        keywords: ['old'],
        enabled: true,
        pinned: false,
        origin: 'manual',
      },
    ],
  }
  const upgraded = readStored(legacy)
  expect(upgraded.folders).toEqual([])
  expect(upgraded.entries[0].folderId).toBeUndefined()
  expect(upgraded.entries[0].inGeneration).toBe(true)
  expect(upgraded.entries[0].era).toBe('')
  expect(upgraded.author.maxTokens).toBe(0)
  expect(upgraded.author.contextTurns).toBe(12)
  expect(upgraded.author.reasoning).toBe('inherit')
  expect(upgraded.tone).toBe('')
  expect(upgraded.customPreset).toBe('')
})

test('discard bad batches entirely and control IDs, pins and enablement locally', () => {
  const encode = (entries: unknown[]) => JSON.stringify({ entries })
  const rows = parseEntries(
    '```json\n' + encode([{ ...ivy, pinned: true, enabled: false }]) + '\n```',
    brief,
    [],
  )
  expect(rows[0]).toEqual(draft({ ...ivy, era: '' }))
  expect(rows[0]).not.toHaveProperty('id')
  for (const bad of [
    '{}',
    'not json',
    encode([null]),
    encode([flood]),
    encode([ivy, ivy]),
    encode([{ ...ivy, text: ' ' }]),
    encode([{ ...ivy, keywords: [] }]),
  ]) {
    expect(() => parseEntries(bad, brief, [])).toThrow(/Nothing was added/)
  }
  expect(() => parseEntries(encode([ivy]), brief, [ivy])).toThrow(/Repeated/)
  expect(readBrief({ ...brief, perCategory: 100 }).perCategory).toBe(100)
  expect(() => readBrief({ ...brief, perCategory: 101 })).toThrow()
  expect(() => readBrief({ ...brief, maxTokens: 100 })).toThrow()
  expect(() => readStored({ ...world, version: 2 })).toThrow()
})

test('strips inline thinking tags and extracts fenced or embedded JSON without relaxing validation', () => {
  const encode = (entries: unknown[]) => JSON.stringify({ entries })
  const withThink = `<think>Weaving Ivy into the harbor lore...</think>\nHere is the JSON:\n\`\`\`json\n${encode([ivy])}\n\`\`\``
  expect(parseEntries(withThink, brief, [])[0]).toEqual(draft({ ...ivy, era: '' }))
  const withPreamble = `Sure, here are the entries: ${encode([ivy])} Hope this helps!`
  expect(parseEntries(withPreamble, brief, [])[0]).toEqual(draft({ ...ivy, era: '' }))
  expect(() => parseEntries('<think>cut off before closing', brief, [])).toThrow(/Nothing was added/)
})

test('cardExtras and worldBooks toggles control greetings, examples, tags, and external lorebooks cleanly', () => {
  const card = {
    name: 'Mara',
    description: 'Ferrymaker',
    personality: 'Patient',
    scenario: 'The crossing',
    first_mes: 'Welcome aboard the ferry.',
    mes_example: 'Mara: Mind the river.',
    alternate_greetings: ['Fog rolls over the dock.'],
    creator_notes: 'Low magic folk valley.',
    tags: ['river', 'mystery'],
    system_prompt: 'SYSTEM_SECRET',
    post_history_instructions: 'POST_SECRET',
  } as CharacterDTO
  const wbEntries = [
    {
      book: 'Vale Book',
      title: 'Lantern Law',
      text: 'Every boat carries two lamps.',
      keywords: ['lamp'],
      constant: true,
    },
    { book: 'Vale Book', title: 'River Toll', text: 'Paid in salt.', keywords: ['river'], constant: false },
  ]
  // Off by default
  const [, offUser] = generationMessages(world, brief, [turn('At the river')], card, wbEntries)
  const off = JSON.parse(String(offUser.content))
  expect(off.characterExtras).toBeUndefined()
  expect(off.worldBookLore).toBeUndefined()

  // Enabled with budgets
  const [, onUser] = generationMessages(
    world,
    { ...brief, cardExtras: true, worldBooks: true, cardExtrasTokens: 250, worldBookTokens: 125 },
    [turn('At the river')],
    card,
    wbEntries,
  )
  const on = JSON.parse(String(onUser.content))
  expect(on.characterExtras.firstGreeting).toContain('Welcome aboard')
  expect(on.characterExtras.exampleDialogue).toContain('Mind the river')
  expect(on.characterExtras.tags).toEqual(['river', 'mystery'])
  expect(on.characterExtras.creatorNotes).toContain('Low magic')
  expect(on.worldBookLore).toHaveLength(2)
  expect(on.worldBookLore[0].title).toBe('Lantern Law')
  expect(String(onUser.content)).not.toMatch(/SYSTEM_SECRET|POST_SECRET/)
})

test('migrates legacy character budgets to token budgets and supports prompt macros + regex rules', () => {
  const legacyV2 = {
    version: 1,
    revision: 2,
    dismissed: '',
    prefs: { inject: true, suggest: true, lookback: 6, matches: 6 },
    author: {
      connection: 'c1',
      model: '',
      freedom: 'balanced',
      recent: true,
      character: true,
      turnChars: 1600,
      loreBudget: 20000,
      cardChars: 8000,
      cardExtrasChars: 4000,
      worldBookBudget: 12000,
    },
    entries: [],
  }
  const migrated = readStored(legacyV2)
  expect(migrated.author).toMatchObject({
    turnTokens: 400,
    loreTokens: 5000,
    cardTokens: 2000,
    cardExtrasTokens: 1000,
    worldBookTokens: 3000,
    entryTokens: 250,
    lengthMode: 'around',
  })

  const [sys] = generationMessages(
    world,
    {
      ...brief,
      entryTokens: 600,
      lengthMode: 'enforce',
      customPreset:
        'Write rich lore around {{target_tokens}} tokens ({{min_tokens}}-{{max_tokens}}). Use STYLE_TAG.',
      presetRules: [
        { id: '1', enabled: true, find: 'STYLE_TAG', replace: 'chronicle prose', isRegex: false, flags: 'g' },
        {
          id: '2',
          enabled: true,
          find: 'chronicle\\s+prose',
          replace: 'vivid chronicle prose',
          isRegex: true,
          flags: 'gi',
        },
      ],
    },
    [turn('At the gate')],
  )
  expect(sys.content).toContain('Write rich lore around 600 tokens (480-708). Use vivid chronicle prose.')
  expect(sys.content).not.toContain('Entry length (Enforced target band:')

  const plan = planNextWave(
    { history: 100, characters: 100, groups: 100 },
    ['history', 'characters', 'groups'],
    6,
  )
  expect(plan).toEqual({ counts: { history: 2, characters: 2, groups: 2 }, total: 6 })
})

test('guards ReDoS regex, escapes $ in macro replacements, preserves rule whitespace, and excludes inGeneration:false from avoidTitles', () => {
  expect(() =>
    readBrief({
      ...brief,
      presetRules: [
        { id: 'bad', enabled: true, find: '([a-z]+)+!', replace: 'x', isRegex: true, flags: 'g' },
      ],
    }),
  ).toThrow(/Unsafe backtracking/)
  // Disabled invalid regex is allowed without failing generation
  expect(
    readBrief({
      ...brief,
      presetRules: [
        { id: 'off', enabled: false, find: '[unclosed', replace: 'x', isRegex: true, flags: 'g' },
      ],
    }).presetRules,
  ).toHaveLength(1)

  // Whitespace-sensitive rule and $ in macro value stay literal
  const [sys, usr] = generationMessages(
    world,
    {
      ...brief,
      categories: ['groups'],
      tone: '1920s pulp ($100 ransom, $& gritty)',
      customPreset: 'Tone: TONE_SLOT — end.',
      presetRules: [
        { id: 'r1', enabled: true, find: 'TONE_SLOT', replace: '{{world_tone}}', isRegex: true, flags: 'g' },
        { id: 'r2', enabled: true, find: ' — ', replace: ' : ', isRegex: false, flags: 'g' },
      ],
    },
    [],
  )
  expect(sys.content).toContain('Tone: 1920s pulp ($100 ransom, $& gritty) : end.')
  // excludedFromGen (category: 'groups', inGeneration: false) must NOT leak into avoidTitles!
  const avoid = JSON.parse(String(usr.content)).avoidTitles
  expect(avoid?.groups ?? []).not.toContain('Private Note')
})
