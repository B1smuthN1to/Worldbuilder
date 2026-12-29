import { expect, test } from 'bun:test'
import type { CharacterDTO, LlmMessageDTO } from 'lumiverse-spindle-types'
import { inject, recall } from '../src/recall'
import { suggest } from '../src/moments'
import { generationMessages } from '../src/generation'
import { draft, emptyWorld, parseEntries, readBrief, readStored, type Entry, type Brief } from '../src/world'

const ivy: Entry = {
  category: 'characters',
  title: 'Ivy Reed',
  text: 'She keeps the lighthouse.',
  keywords: ['Ivy', '灯台'],
  enabled: true,
  pinned: false,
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
const secret: Entry = { ...town, text: 'Never reveal.', id: '4', enabled: false, pinned: true }
const world = { ...emptyWorld(), entries: [ivy, town, flood, secret] }
const brief: Brief = {
  ...world.author,
  connection: 'main',
  moment: 'skip',
  elapsed: 'a year',
  categories: ['characters'],
  perCategory: 1,
  focus: 'The river',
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
  expect(result.messages[2].content).not.toContain('Copper')
  expect(result.messages[2].content).not.toContain(secret.text)
  expect(result.messages[3]).toBe(messages[2])
  expect(result.messages[4]).toBe(messages[3])
  expect(inject(world, result.messages)).toBe(result.messages)
  const plain = [{ role: 'system' as const, content: 'Ivy' }]
  expect(inject({ ...world, entries: [ivy] }, plain)).toBe(plain)
})
test('generation includes enabled lore, bounded visible turns and selected character fields only', () => {
  const card = {
    name: 'Mara',
    description: 'A sailor',
    personality: 'Blunt',
    scenario: 'Home',
    system_prompt: 'Secret',
    creator_notes: 'Private',
  } as CharacterDTO
  const turns = [turn('Ivy'), { ...turn('Hidden'), hidden: true }, { ...turn('Skip'), role: 'system' }]
  const [system, user] = generationMessages(world, brief, turns, card)
  expect(system.content).toContain('Bridge the stated interval')
  expect(system.content).toContain('characters (1 total)')
  expect(user.content).toContain('Mara')
  expect(user.content).toContain('A flood.')
  expect(user.content).not.toMatch(/Secret|Hidden|Skip|Never reveal|Private/)
  const without = generationMessages(world, { ...brief, recent: false, character: false }, turns, card)
  expect(JSON.parse(String(without[1].content)).recentTurns).toEqual([])
  expect(without[1].content).not.toContain('Mara')
})
test('discard bad batches entirely and control IDs, pins and enablement locally', () => {
  const encode = (entries: unknown[]) => JSON.stringify({ entries })
  const rows = parseEntries(
    '```json\n' + encode([{ ...ivy, pinned: true, enabled: false }]) + '\n```',
    brief,
    [],
  )
  expect(rows[0]).toEqual(draft(ivy))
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
  expect(() => readBrief({ ...brief, perCategory: 100 })).toThrow()
  expect(() => readStored({ ...world, version: 2 })).toThrow()
})

test('strips inline thinking tags and extracts fenced or embedded JSON without relaxing validation', () => {
  const encode = (entries: unknown[]) => JSON.stringify({ entries })
  const withThink = `<think>Weaving Ivy into the harbor lore...</think>\nHere is the JSON:\n\`\`\`json\n${encode([ivy])}\n\`\`\``
  expect(parseEntries(withThink, brief, [])[0]).toEqual(draft(ivy))
  const withPreamble = `Sure, here are the entries: ${encode([ivy])} Hope this helps!`
  expect(parseEntries(withPreamble, brief, [])[0]).toEqual(draft(ivy))
  expect(() => parseEntries('<think>cut off before closing', brief, [])).toThrow(/Nothing was added/)
})
