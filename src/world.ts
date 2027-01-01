import { moments, type Moment, type Suggestion } from './moments'
import { freedom } from './preset'
import { CHARS_PER_TOKEN, estimateTokens } from './tokens'

export const categories = ['history', 'characters', 'groups'] as const
export type Category = (typeof categories)[number]
export const names = { history: 'History', characters: 'Characters', groups: 'Groups' }

export const reasoningModes = ['inherit', 'off', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type ReasoningMode = (typeof reasoningModes)[number]

export const lengthModes = ['around', 'enforce', 'ceiling'] as const
export type LengthMode = (typeof lengthModes)[number]

export type PresetRule = {
  id: string
  enabled: boolean
  find: string
  replace: string
  isRegex: boolean
  flags?: string
}

export type Lore = { category: Category; title: string; text: string; keywords: string[]; era?: string }
export type Folder = { id: string; name: string; color: string }
export type Draft = Lore & {
  folderId?: string
  enabled: boolean
  pinned: boolean
  inGeneration: boolean
  era: string
}
export type Entry = Draft & {
  id: string
  origin: 'manual' | 'generated' | 'imported'
  batch?: string
  tokens?: number
}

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
  entryTokens: number
  lengthMode: LengthMode
  maxTokens: number
  contextTurns: number
  turnTokens: number
  loreTokens: number
  cardTokens: number
  cardExtras: boolean
  worldBooks: boolean
  cardExtrasTokens: number
  worldBookTokens: number
}
export type Brief = Author & {
  moment: Moment
  elapsed: string
  era: string
  focus: string
  perCategory: number
  categories: Category[]
  folderId?: string
  seedId?: string
  tone: string
  customPreset: string
  presetRules: PresetRule[]
}
export type World = {
  version: 1
  revision: number
  entries: Entry[]
  folders: Folder[]
  prefs: Preferences
  author: Author
  dismissed: string
  tone: string
  customPreset: string
  presetRules: PresetRule[]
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
    entryTokens: 250,
    lengthMode: 'around',
    maxTokens: 0,
    contextTurns: 12,
    turnTokens: 300,
    loreTokens: 4000,
    cardTokens: 1500,
    cardExtras: false,
    worldBooks: false,
    cardExtrasTokens: 1000,
    worldBookTokens: 3000,
  }
}

export function emptyWorld(): World {
  return {
    version: 1,
    revision: 0,
    entries: [],
    folders: [],
    dismissed: '',
    tone: '',
    customPreset: '',
    presetRules: [],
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
  folderId?: string | null
  enabled?: boolean
  inGeneration?: boolean
  pinned?: boolean
}
export type Action =
  | { type: 'save'; id?: string; entry: Draft }
  | { type: 'delete'; id: string }
  | { type: 'saveFolder'; id?: string; name: string; color: string }
  | { type: 'deleteFolder'; id: string }
  | { type: 'preferences'; prefs: Preferences }
  | { type: 'worldMeta'; tone: string; customPreset: string; presetRules?: PresetRule[] }
  | { type: 'dismiss'; key: string }
  | { type: 'generate'; brief: Brief }
  | { type: 'reroll'; id: string }
  | { type: 'restore'; entry: Entry }
  | { type: 'bulk'; ids: string[]; patch: BulkPatch }
  | { type: 'undo'; batch: string }
  | { type: 'import'; entries: Draft[]; folders?: Folder[] }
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
  | { type: 'saveWorldMeta'; tone?: string; customPreset?: string; presetRules?: PresetRule[] }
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
export type ProgressMessage = {
  type: 'progress'
  request: string
  chat: string
  completed: number
  total: number
  wave: number
  waves: number
  phase?: 'writing' | 'refining'
}
export type Result =
  | { snapshot: Snapshot; previous?: Entry; partial?: { completed: number; total: number; reason: string } }
  | { models: Model[] }
  | { book: BookResult; refreshed?: Snapshot }
  | { ok: true }
export type Reply = { request: string; chat: string } & (Result | { error: string })

export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}
function idField(input: unknown, max: number, label: string, optional = false): string {
  check(
    typeof input === 'string' && (optional || input.trim()) && input.trim().length <= max,
    `${label} is invalid or too long.`,
  )
  return input.trim()
}
function tokenField(input: unknown, maxTokens: number, label: string, optional = false): string {
  check(typeof input === 'string', `${label} must be text.`)
  const trimmed = input.trim()
  check(optional || trimmed.length > 0, `${label} cannot be empty.`)
  check(
    estimateTokens(trimmed) <= maxTokens,
    `${label} must be at most ${maxTokens.toLocaleString()} tokens.`,
  )
  return trimmed
}
function numberIn(value: number, min: number, max: number, label = 'Value') {
  check(
    Number.isInteger(value) && value >= min && value <= max,
    `${label} must be an integer from ${min.toLocaleString()} to ${max.toLocaleString()}.`,
  )
  return value
}
function flag(value: boolean): boolean {
  check(typeof value === 'boolean', 'Invalid toggle value.')
  return value
}
const unsafeRegex = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]|(?:\.\*|\.\+){2,}/
export function isSafeRegex(pattern: string, flags = 'g'): boolean {
  if (!pattern) return true
  if (pattern.length > 240 || unsafeRegex.test(pattern)) return false
  try {
    new RegExp(pattern, flags)
    return true
  } catch {
    return false
  }
}
export function readPresetRules(raw: unknown): PresetRule[] {
  if (!raw) return []
  check(Array.isArray(raw) && raw.length <= 12, 'Use up to 12 prompt rules.')
  return raw.map((item, idx) => {
    const r = item as Partial<PresetRule>
    check(r && typeof r === 'object', 'Invalid prompt rule.')
    const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 80) : `rule-${idx}`
    const find = typeof r.find === 'string' ? r.find : ''
    const replace = typeof r.replace === 'string' ? r.replace : ''
    check(find.length <= 240, 'Rule pattern is too long.')
    check(estimateTokens(replace) <= 400, 'Rule replacement must be at most 400 tokens.')
    const enabled = flag(r.enabled ?? true)
    const isRegex = flag(r.isRegex ?? false)
    const rawFlags = typeof r.flags === 'string' ? r.flags.replace(/[^gimsu]/g, '') : 'g'
    const flags = [...new Set(rawFlags.split(''))].join('')
    if (enabled && isRegex && find) {
      check(!unsafeRegex.test(find), `Unsafe backtracking regex pattern in prompt rule: ${find}`)
      try {
        new RegExp(find, flags)
      } catch {
        throw new Error(`Invalid regex pattern in prompt rule: ${find}`)
      }
    }
    return { id, enabled, find, replace, isRegex, flags }
  })
}
export function preferences(p: Preferences): Preferences {
  return {
    inject: flag(p.inject),
    suggest: flag(p.suggest),
    lookback: numberIn(p.lookback, 1, 12, 'Recent turns'),
    matches: numberIn(p.matches, 1, 20, 'Scene match limit'),
  }
}

type LegacyAuthorInput = Partial<Author> & {
  turnChars?: number
  loreBudget?: number
  cardChars?: number
  cardExtrasChars?: number
  worldBookBudget?: number
}

function migrateBudget(
  tokenVal: unknown,
  legacyChars: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof tokenVal === 'number') return tokenVal
  if (typeof legacyChars === 'number' && Number.isFinite(legacyChars)) {
    return Math.max(min, Math.min(max, Math.round(legacyChars / CHARS_PER_TOKEN)))
  }
  return fallback
}

export function readAuthor(input: LegacyAuthorInput | undefined, requireConnection = false): Author {
  const base = defaultAuthor()
  const raw = input ?? {}
  const a: Author = {
    ...base,
    ...raw,
    turnTokens: migrateBudget(raw.turnTokens, raw.turnChars, base.turnTokens, 50, 4000),
    loreTokens: migrateBudget(raw.loreTokens, raw.loreBudget, base.loreTokens, 0, 32000),
    cardTokens: migrateBudget(raw.cardTokens, raw.cardChars, base.cardTokens, 125, 8000),
    cardExtrasTokens: migrateBudget(
      raw.cardExtrasTokens,
      raw.cardExtrasChars,
      base.cardExtrasTokens,
      125,
      8000,
    ),
    worldBookTokens: migrateBudget(raw.worldBookTokens, raw.worldBookBudget, base.worldBookTokens, 0, 32000),
  }
  check(Object.hasOwn(freedom, a.freedom), 'Choose a valid creative scope.')
  check(reasoningModes.includes(a.reasoning), 'Choose a valid thinking level.')
  check(lengthModes.includes(a.lengthMode), 'Choose a valid entry length mode.')
  const maxTokens = a.maxTokens === 0 ? 0 : numberIn(a.maxTokens, 256, 65536, 'Max output tokens')
  return {
    connection: idField(a.connection, 200, 'Connection', !requireConnection),
    model: idField(a.model, 300, 'Model ID', true),
    freedom: a.freedom,
    recent: flag(a.recent),
    character: flag(a.character),
    reasoning: a.reasoning,
    includeLore: flag(a.includeLore),
    newInGeneration: flag(a.newInGeneration),
    entryTokens: numberIn(a.entryTokens, 60, 2000, 'Target tokens per entry'),
    lengthMode: a.lengthMode,
    maxTokens,
    contextTurns: numberIn(a.contextTurns, 1, 40, 'Recent turns limit'),
    turnTokens: numberIn(a.turnTokens, 50, 4000, 'Tokens per turn'),
    loreTokens: numberIn(a.loreTokens, 0, 32000, 'Existing lore budget (tokens)'),
    cardTokens: numberIn(a.cardTokens, 125, 8000, 'Character card budget (tokens)'),
    cardExtras: flag(a.cardExtras),
    worldBooks: flag(a.worldBooks),
    cardExtrasTokens: numberIn(a.cardExtrasTokens, 125, 8000, 'Card extras budget (tokens)'),
    worldBookTokens: numberIn(a.worldBookTokens, 0, 32000, 'World Books budget (tokens)'),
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
    elapsed: b.moment === 'skip' ? tokenField(b.elapsed ?? '', 40, 'Time elapsed', true) : '',
    era: tokenField(b.era ?? '', 25, 'Era label', true),
    categories: [...new Set(b.categories)],
    perCategory: numberIn(b.perCategory, 1, 100, 'Entries per category'),
    focus: tokenField(b.focus ?? '', 800, 'Writing brief', true),
    folderId: b.folderId,
    seedId: b.seedId ? idField(b.seedId, 160, 'Seed entry', true) : undefined,
    tone: tokenField(b.tone ?? '', 200, 'World tone', true),
    customPreset: tokenField(b.customPreset ?? '', 2500, 'Custom writing preset', true),
    presetRules: readPresetRules(b.presetRules),
  }
}
export const folderNameLimit = 60
export function folderKey(name: string) {
  return name.trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
}
export function readFolder(input: Folder): Folder {
  const id = idField(input?.id, 160, 'Folder ID')
  const name = idField(input.name, folderNameLimit, 'Folder name')
  check(typeof input.color === 'string' && /^#[0-9a-f]{6}$/i.test(input.color), 'Invalid folder color.')
  return { id, name, color: input.color.toLowerCase() }
}
export function readFolders(raw: unknown = []): Folder[] {
  check(Array.isArray(raw), 'Invalid folder list.')
  const folders = raw.map(readFolder)
  check(new Set(folders.map((f) => f.id)).size === folders.length, 'Duplicate folder ID.')
  check(new Set(folders.map((f) => folderKey(f.name))).size === folders.length, 'Duplicate folder name.')
  return folders
}
export function draft(input: Partial<Draft> & Lore): Draft {
  check(input && categories.includes(input.category), 'Use history, characters or groups.')
  const words = input.keywords ?? []
  check(Array.isArray(words) && words.length <= 12, 'Use up to 12 keywords.')
  return {
    ...(input.folderId !== undefined ? { folderId: idField(input.folderId, 160, 'Folder ID') } : {}),
    category: input.category,
    title: tokenField(input.title, 40, 'Title'),
    text: tokenField(input.text, 4000, 'Lore'),
    keywords: [...new Set(words.map((word) => tokenField(word, 25, 'Keyword')))],
    enabled: flag(input.enabled ?? true),
    pinned: flag(input.pinned ?? false),
    inGeneration: flag(input.inGeneration ?? true),
    era: tokenField(input.era ?? '', 25, 'Era label', true),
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
  const author = readAuthor(w.author as LegacyAuthorInput, false)
  const folders = readFolders(w.folders)
  const folderIds = new Set(folders.map((f) => f.id))
  const entries: Entry[] = w.entries.map((entry) => {
    check(typeof entry?.id === 'string', 'Invalid stored entry.')
    const normalized = draft(entry)
    if (normalized.folderId && !folderIds.has(normalized.folderId)) delete normalized.folderId
    return {
      ...normalized,
      id: entry.id,
      origin: entry.origin === 'generated' || entry.origin === 'imported' ? entry.origin : 'manual',
      ...(entry.batch ? { batch: entry.batch } : {}),
      ...(typeof entry.tokens === 'number' && Number.isInteger(entry.tokens) && entry.tokens > 0
        ? { tokens: entry.tokens }
        : {}),
    }
  })
  return {
    version: 1,
    revision: w.revision!,
    entries,
    folders,
    prefs,
    author,
    dismissed: typeof w.dismissed === 'string' ? w.dismissed : '',
    tone: typeof w.tone === 'string' ? tokenField(w.tone, 200, 'World tone', true) : '',
    customPreset:
      typeof w.customPreset === 'string'
        ? tokenField(w.customPreset, 2500, 'Custom writing preset', true)
        : '',
    presetRules: readPresetRules(w.presetRules),
  }
}
export function extractJsonObject(raw: string): string {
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
export function parseWaveEntries(
  content: string,
  expectedCounts: Partial<Record<Category, number>>,
  newInGeneration: boolean,
  existing: Entry[],
  era = '',
): Draft[] {
  const activeCategories = categories.filter((c) => (expectedCounts[c] ?? 0) > 0)
  const expectedTotal = activeCategories.reduce((sum, c) => sum + (expectedCounts[c] ?? 0), 0)
  try {
    const json = extractJsonObject(content)
    const rows: unknown = JSON.parse(json)?.entries
    check(Array.isArray(rows) && rows.length === expectedTotal, 'Wrong entry count.')
    const seen = new Set(existing.map(identity))
    const entries = rows.map((row) => {
      const e = draft({
        ...(row as Lore),
        folderId: undefined,
        enabled: true,
        pinned: false,
        inGeneration: newInGeneration,
        era,
      })
      check(e.keywords.length > 0, 'Missing keywords.')
      check(!seen.has(identity(e)), 'Repeated title.')
      seen.add(identity(e))
      return e
    })
    for (const c of activeCategories) {
      check(entries.filter((e) => e.category === c).length === expectedCounts[c], `Wrong count for ${c}.`)
    }
    return entries
  } catch (e) {
    const detail = e instanceof SyntaxError ? 'Expected JSON.' : (e as Error).message
    throw new Error(
      `Could not use the model response. ${detail} Nothing was added. Try a smaller batch or another model.`,
    )
  }
}
export function parseEntries(
  content: string,
  b: Pick<Brief, 'categories' | 'perCategory' | 'newInGeneration'>,
  existing: Entry[],
  era = '',
): Draft[] {
  const expected: Partial<Record<Category, number>> = {}
  for (const c of b.categories) expected[c] = b.perCategory
  return parseWaveEntries(content, expected, b.newInGeneration, existing, era)
}
