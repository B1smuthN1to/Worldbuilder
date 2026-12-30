import { moments, type Moment, type Suggestion } from './moments'
import { freedom } from './preset'

export const categories = ['history', 'characters', 'groups'] as const
export type Category = (typeof categories)[number]
export const names = { history: 'History', characters: 'Characters', groups: 'Groups' }

export const reasoningModes = ['inherit', 'off', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type ReasoningMode = (typeof reasoningModes)[number]

export type Lore = { category: Category; title: string; text: string; keywords: string[]; era?: string }
export type Draft = Lore & { enabled: boolean; pinned: boolean; inGeneration: boolean; era: string }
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
  reasoning: ReasoningMode
  includeLore: boolean
  newInGeneration: boolean
  maxTokens: number
  contextTurns: number
  turnChars: number
  loreBudget: number
  cardChars: number
  cardExtras: boolean
  worldBooks: boolean
  cardExtrasChars: number
  worldBookBudget: number
}
export type Brief = Author & {
  moment: Moment
  elapsed: string
  era: string
  focus: string
  perCategory: number
  categories: Category[]
  seedId?: string
  tone: string
  customPreset: string
}
export type World = {
  version: 1
  revision: number
  entries: Entry[]
  prefs: Preferences
  author: Author
  dismissed: string
  tone: string
  customPreset: string
}

export function defaultAuthor(): Author {
  return {
    connection: '',
    model: '',
    freedom: 'balanced',
    recent: true,
    character: true,
    reasoning: 'inherit',
    includeLore: true,
    newInGeneration: true,
    maxTokens: 0,
    contextTurns: 12,
    turnChars: 1200,
    loreBudget: 16000,
    cardChars: 6000,
    cardExtras: false,
    worldBooks: false,
    cardExtrasChars: 4000,
    worldBookBudget: 12000,
  }
}

export function emptyWorld(): World {
  return {
    version: 1,
    revision: 0,
    entries: [],
    dismissed: '',
    tone: '',
    customPreset: '',
    prefs: { inject: true, suggest: true, lookback: 6, matches: 6 },
    author: defaultAuthor(),
  }
}

export type Match = { id: string; reason: string }
export type AttachedBook = { id: string; name: string }
export type Snapshot = {
  world: World
  name: string
  characterName: string
  attachedBooks: AttachedBook[]
  booksWarning?: string
  suggestion: Suggestion | null
  preview: Match[]
  warning: string
}
export type BulkPatch = {
  enabled?: boolean
  inGeneration?: boolean
  pinned?: boolean
}
export type Action =
  | { type: 'save'; id?: string; entry: Draft }
  | { type: 'delete'; id: string }
  | { type: 'preferences'; prefs: Preferences }
  | { type: 'worldMeta'; tone: string; customPreset: string }
  | { type: 'dismiss'; key: string }
  | { type: 'generate'; brief: Brief }
  | { type: 'reroll'; id: string }
  | { type: 'restore'; entry: Entry }
  | { type: 'bulk'; ids: string[]; patch: BulkPatch }
  | { type: 'undo'; batch: string }
  | { type: 'import'; entries: Draft[] }
  | {
      type: 'exportBook'
      mode: 'create' | 'append'
      name: string
      targetBookId?: string
      attachToCard?: boolean
      includeDisabled: boolean
    }
export type Command =
  | { type: 'load' }
  | { type: 'models'; connection: string }
  | { type: 'saveAuthor'; author: Partial<Author> }
  | (Action & { revision: number })
export type Request = { request: string; chat: string; command: Command }
export type Model = { id: string; label: string }
export type BookResult = {
  id: string
  name: string
  count: number
  skipped: number
  mode: 'create' | 'append'
  attached: boolean
  attachWarning?: string
}
export type Result =
  | { snapshot: Snapshot; previous?: Entry }
  | { models: Model[] }
  | { book: BookResult; refreshed?: Snapshot }
  | { ok: true }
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
function numberIn(value: number, min: number, max: number, label = 'Value') {
  check(
    Number.isInteger(value) && value >= min && value <= max,
    `${label} must be an integer from ${min} to ${max}.`,
  )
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
    lookback: numberIn(p.lookback, 1, 12, 'Recent turns'),
    matches: numberIn(p.matches, 1, 20, 'Scene match limit'),
  }
}
export function readAuthor(input: Partial<Author> | undefined, requireConnection = false): Author {
  const base = defaultAuthor()
  const a = { ...base, ...(input ?? {}) }
  check(Object.hasOwn(freedom, a.freedom), 'Choose a valid creative scope.')
  check(reasoningModes.includes(a.reasoning), 'Choose a valid thinking level.')
  const maxTokens = a.maxTokens === 0 ? 0 : numberIn(a.maxTokens, 256, 65536, 'Max output tokens')
  return {
    connection: field(a.connection, 200, 'Connection', !requireConnection),
    model: field(a.model, 300, 'Model ID', true),
    freedom: a.freedom,
    recent: flag(a.recent),
    character: flag(a.character),
    reasoning: a.reasoning,
    includeLore: flag(a.includeLore),
    newInGeneration: flag(a.newInGeneration),
    maxTokens,
    contextTurns: numberIn(a.contextTurns, 1, 40, 'Recent turns limit'),
    turnChars: numberIn(a.turnChars, 200, 6000, 'Characters per turn'),
    loreBudget: numberIn(a.loreBudget, 0, 64000, 'Existing lore budget'),
    cardChars: numberIn(a.cardChars, 500, 16000, 'Character card budget'),
    cardExtras: flag(a.cardExtras),
    worldBooks: flag(a.worldBooks),
    cardExtrasChars: numberIn(a.cardExtrasChars, 500, 16000, 'Card extras budget'),
    worldBookBudget: numberIn(a.worldBookBudget, 0, 64000, 'World Books budget'),
  }
}
export function readBrief(b: Brief): Brief {
  check(b && Object.hasOwn(moments, b.moment), 'Choose a story moment.')
  check(
    Array.isArray(b.categories) && b.categories.length && b.categories.every((c) => categories.includes(c)),
    'Choose at least one category.',
  )
  const author = readAuthor(b, true)
  return {
    ...author,
    moment: b.moment,
    elapsed: b.moment === 'skip' ? field(b.elapsed ?? '', 160, 'Time elapsed', true) : '',
    era: field(b.era ?? '', 80, 'Era label', true),
    categories: [...new Set(b.categories)],
    perCategory: numberIn(b.perCategory, 1, 3, 'Entries per category'),
    focus: field(b.focus ?? '', 2400, 'Writing brief', true),
    seedId: b.seedId ? field(b.seedId, 160, 'Seed entry', true) : undefined,
    tone: field(b.tone ?? '', 600, 'World tone', true),
    customPreset: field(b.customPreset ?? '', 8000, 'Custom writing preset', true),
  }
}
export function draft(input: Partial<Draft> & Lore): Draft {
  check(input && categories.includes(input.category), 'Use history, characters or groups.')
  const words = input.keywords ?? []
  check(Array.isArray(words) && words.length <= 12, 'Use up to 12 keywords.')
  return {
    category: input.category,
    title: field(input.title, 120, 'Title'),
    text: field(input.text, 2400, 'Lore'),
    keywords: [...new Set(words.map((word) => field(word, 80, 'Keyword')))],
    enabled: flag(input.enabled ?? true),
    pinned: flag(input.pinned ?? false),
    inGeneration: flag(input.inGeneration ?? true),
    era: field(input.era ?? '', 80, 'Era label', true),
  }
}
export function identity(e: Lore) {
  return `${e.category}:${e.title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')}`
}
export function readStored(raw: unknown): World {
  const w = raw as Partial<World>
  check(
    w?.version === 1 && Number.isSafeInteger(w.revision) && Array.isArray(w.entries) && w.author,
    'This world is unreadable or from another version. No changes were made.',
  )
  const prefs = preferences(w.prefs as Preferences)
  const author = readAuthor(w.author, false)
  const entries: Entry[] = w.entries.map((entry) => {
    check(typeof entry?.id === 'string', 'Invalid stored entry.')
    const normalized = draft(entry)
    return {
      ...normalized,
      id: entry.id,
      origin: entry.origin === 'generated' || entry.origin === 'imported' ? entry.origin : 'manual',
      ...(entry.batch ? { batch: entry.batch } : {}),
    }
  })
  return {
    version: 1,
    revision: w.revision!,
    entries,
    prefs,
    author,
    dismissed: typeof w.dismissed === 'string' ? w.dismissed : '',
    tone: typeof w.tone === 'string' ? field(w.tone, 600, 'World tone', true) : '',
    customPreset:
      typeof w.customPreset === 'string' ? field(w.customPreset, 8000, 'Custom writing preset', true) : '',
  }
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
export function parseEntries(
  content: string,
  b: Pick<Brief, 'categories' | 'perCategory' | 'newInGeneration'>,
  existing: Entry[],
  era = '',
): Draft[] {
  try {
    const json = extractJsonObject(content)
    const rows: unknown = JSON.parse(json)?.entries
    check(Array.isArray(rows) && rows.length === b.perCategory * b.categories.length, 'Wrong entry count.')
    const seen = new Set(existing.map(identity))
    const entries = rows.map((row) => {
      const e = draft({
        ...(row as Lore),
        enabled: true,
        pinned: false,
        inGeneration: b.newInGeneration,
        era,
      })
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
