import { moments, type Moment, type Suggestion } from './moments'
import { freedom } from './preset'

export const categories = ['history', 'characters', 'groups'] as const
export type Category = (typeof categories)[number]
export const names = { history: 'History', characters: 'Characters', groups: 'Groups' }
export type Lore = { category: Category; title: string; text: string; keywords: string[] }
export type Draft = Lore & { enabled: boolean; pinned: boolean }
export type Entry = Draft & { id: string; origin: 'manual' | 'generated' | 'imported'; batch?: string }
export type Preferences = {
  inject: boolean
  suggest: boolean
  lookback: number
  matches: number
}
export type Author = {
  connection: string
  model: string
  freedom: keyof typeof freedom
  recent: boolean
  character: boolean
}
export type Brief = Author & {
  moment: Moment
  elapsed: string
  focus: string
  perCategory: number
  categories: Category[]
}
export type World = {
  version: 1
  revision: number
  entries: Entry[]
  prefs: Preferences
  author: Author
  dismissed: string
}
export function emptyWorld(): World {
  return {
    version: 1,
    revision: 0,
    entries: [],
    dismissed: '',
    prefs: { inject: true, suggest: true, lookback: 6, matches: 6 },
    author: { connection: '', model: '', freedom: 'balanced', recent: true, character: true },
  }
}
export type Match = { id: string; reason: string }
export type Snapshot = {
  world: World
  name: string
  suggestion: Suggestion | null
  preview: Match[]
  warning: string
}
export type Action =
  | { type: 'save'; id?: string; entry: Draft }
  | { type: 'delete'; id: string }
  | { type: 'preferences'; prefs: Preferences }
  | { type: 'dismiss'; key: string }
  | { type: 'generate'; brief: Brief }
  | { type: 'undo'; batch: string }
  | { type: 'import'; entries: Draft[] }
export type Command =
  | { type: 'load' }
  | { type: 'models'; connection: string }
  | (Action & { revision: number })
export type Request = { request: string; chat: string; command: Command }
export type Model = { id: string; label: string }
export type Result = { snapshot: Snapshot } | { models: Model[] }
export type Reply = { request: string; chat: string } & (Result | { error: string })

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}
function field(input: unknown, max: number, label: string, optional = false): string {
  check(
    typeof input === 'string' && (optional || input.trim()) && input.trim().length <= max,
    `${label} must be ${optional ? 'at most' : 'between 1 and'} ${max} characters.`,
  )
  return input.trim()
}
function numberIn(value: number, min: number, max: number) {
  check(Number.isInteger(value) && value >= min && value <= max, `Choose a number from ${min} to ${max}.`)
  return value
}
function flag(value: boolean): boolean {
  check(typeof value === 'boolean', 'Invalid toggle value.')
  return value
}
export function preferences(p: Preferences): Preferences {
  return {
    inject: flag(p.inject),
    suggest: flag(p.suggest),
    lookback: numberIn(p.lookback, 1, 12),
    matches: numberIn(p.matches, 1, 20),
  }
}
export function readBrief(b: Brief): Brief {
  check(
    b && Object.hasOwn(moments, b.moment) && Object.hasOwn(freedom, b.freedom),
    'Choose a story moment and creative scope.',
  )
  check(
    Array.isArray(b.categories) && b.categories.length && b.categories.every((c) => categories.includes(c)),
    'Choose at least one category.',
  )
  return {
    connection: field(b.connection, 200, 'Connection'),
    model: field(b.model, 300, 'Model ID', true),
    moment: b.moment,
    elapsed: b.moment === 'skip' ? field(b.elapsed, 160, 'Time elapsed', true) : '',
    freedom: b.freedom,
    recent: flag(b.recent),
    character: flag(b.character),
    categories: [...new Set(b.categories)],
    perCategory: numberIn(b.perCategory, 1, 3),
    focus: field(b.focus, 2400, 'Writing brief', true),
  }
}
export function draft(input: Draft): Draft {
  check(input && categories.includes(input.category), 'Use history, characters or groups.')
  const words = input.keywords ?? []
  check(Array.isArray(words) && words.length <= 12, 'Use up to 12 keywords.')
  return {
    category: input.category,
    title: field(input.title, 120, 'Title'),
    text: field(input.text, 2400, 'Lore'),
    keywords: [...new Set(words.map((word) => field(word, 80, 'Keyword')))],
    enabled: flag(input.enabled),
    pinned: flag(input.pinned),
  }
}
export function identity(e: Lore) {
  return `${e.category}:${e.title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')}`
}
export function readStored(raw: unknown): World {
  const w = raw as World
  check(
    w?.version === 1 && Number.isSafeInteger(w.revision) && Array.isArray(w.entries) && w.author,
    'This world is unreadable or from another version. No changes were made.',
  )
  preferences(w.prefs)
  for (const entry of w.entries) {
    check(typeof entry?.id === 'string', 'Invalid stored entry.')
    draft(entry)
  }
  return w
}
function extractJsonObject(raw: string): string {
  // Strip any inline thinking blocks some providers emit when auto-parsing is off.
  const cleaned = raw
    .replace(/<(?:think|thought|thinking)>[\s\S]*?<\/(?:think|thought|thinking)>/gi, '')
    .trim()
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  if (fenced?.[1]) return fenced[1].trim()
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) return cleaned
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start !== -1 && end > start) return cleaned.slice(start, end + 1)
  return cleaned
}
export function parseEntries(content: string, b: Brief, existing: Entry[]): Draft[] {
  try {
    const json = extractJsonObject(content)
    const rows: unknown = JSON.parse(json)?.entries
    check(Array.isArray(rows) && rows.length === b.perCategory * b.categories.length, 'Wrong entry count.')
    const seen = new Set(existing.map(identity))
    const entries = rows.map((row) => {
      const e = draft({ ...row, enabled: true, pinned: false })
      check(e.keywords.length > 0, 'Missing keywords.')
      check(!seen.has(identity(e)), 'Repeated title.')
      seen.add(identity(e))
      return e
    })
    for (const c of b.categories)
      check(entries.filter((e) => e.category === c).length === b.perCategory, `Wrong count for ${c}.`)
    return entries
  } catch (e) {
    const detail = e instanceof SyntaxError ? 'Expected JSON.' : (e as Error).message
    throw new Error(
      `Could not use the model response. ${detail} Nothing was added. Try a smaller batch or another model.`,
    )
  }
}
