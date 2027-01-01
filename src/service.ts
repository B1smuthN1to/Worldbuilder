import type {
  CharacterDTO,
  ConnectionProfileDTO,
  GenerationReasoningOverrideDTO,
  GenerationRequestDTO,
  LlmMessageDTO,
  SpindleAPI,
  WorldBookEntryDTO,
} from 'lumiverse-spindle-types'
import {
  categories,
  check,
  draft,
  emptyWorld,
  extractJsonObject,
  identity,
  folderKey,
  readFolder,
  readFolders,
  names,
  parseWaveEntries,
  preferences,
  readAuthor,
  readBrief,
  readPresetRules,
  readStored,
} from './world'
import type {
  Action,
  AttachedBook,
  Author,
  Brief,
  Category,
  Draft,
  Entry,
  LengthMode,
  ProgressMessage,
  ReasoningMode,
  Reply,
  Request,
  Result,
  Snapshot,
  World,
} from './world'
import { suggest, type Moment, type Turn } from './moments'
import { inject, recall } from './recall'
import {
  computeWaveSize as calcWaveSize,
  generationMessages,
  lengthBand,
  lengthRepairMessages,
  planNextWave,
  reasoningReserve,
  rerollMessages,
  type ExternalBookEntry,
} from './generation'
import { estimateTokens } from './tokens'

const validId = (id: string) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(id)
const worldFile = (id: string) => `worlds/${id}.json`
const defaultsFile = 'author-defaults.json'
const conflict = 'This world has changed. Reload it before trying again.'
const WAVE_TIMEOUT_MS = 150_000

type RawGenerationOutput = {
  content?: string
  reasoning?: string
  finish_reason?: string
  stop_details?: { type?: string; category?: string; explanation?: string | null }
}

const blockedFinish = /safety|content_filter|prohibited|recitation|refusal|block/i
const lengthFinish = /length|max_tokens/i

function stripThinkingTags(raw: string): { visible: string; hadThinking: boolean } {
  const closed = raw.replace(/<(?:think|thought|thinking)>[\s\S]*?<\/(?:think|thought|thinking)>/gi, '')
  const unclosed = closed.replace(/<(?:think|thought|thinking)>[\s\S]*$/gi, '')
  const visible = unclosed.trim()
  return { visible, hadThinking: unclosed.length !== raw.length }
}

function reasoningOverride(mode: ReasoningMode): GenerationReasoningOverrideDTO | undefined {
  if (mode === 'inherit') return undefined
  if (mode === 'off') return { source: 'off' }
  return { source: 'custom', apiReasoning: true, effort: mode }
}

function effectiveEffort(mode: ReasoningMode, connection: ConnectionProfileDTO): string | undefined {
  if (mode === 'off') return 'off'
  if (mode !== 'inherit') return mode
  const bound = connection.reasoning_bindings?.settings as
    | { apiReasoning?: boolean; reasoningEffort?: string }
    | undefined
  return bound?.apiReasoning ? bound.reasoningEffort : undefined
}

export function computeWaveSize(
  b: Pick<Brief, 'entryTokens' | 'maxTokens' | 'reasoning'>,
  connection: ConnectionProfileDTO,
): number {
  return calcWaveSize(b, effectiveEffort(b.reasoning, connection))
}

function outputBudget(
  waveEntries: number,
  entryTokens: number,
  connection: ConnectionProfileDTO,
  mode: ReasoningMode,
  customMaxTokens: number,
): number {
  if (customMaxTokens > 0) return customMaxTokens
  const perEntry = Math.ceil(entryTokens * 1.35) + 160
  const contentNeeded = 1024 + waveEntries * perEntry
  const effort = effectiveEffort(mode, connection)
  const reserve = reasoningReserve(effort)
  const floor =
    effort === 'max'
      ? 40960
      : effort === 'xhigh'
        ? 32768
        : effort === 'high'
          ? 20480
          : effort === 'medium'
            ? 12288
            : mode === 'off'
              ? 4096
              : 8192
  return Math.min(65536, Math.max(floor, contentNeeded + reserve))
}

function stopReason(out?: RawGenerationOutput): string {
  const detail = out?.stop_details?.explanation || out?.stop_details?.category
  return detail || out?.finish_reason || ''
}

function isBlocked(out?: RawGenerationOutput): boolean {
  const kind = out?.stop_details?.type
  return (
    kind === 'blocked_prompt' ||
    kind === 'refusal' ||
    blockedFinish.test(out?.finish_reason || '') ||
    blockedFinish.test(out?.stop_details?.category || '')
  )
}

async function countExactTokens(
  api: SpindleAPI,
  text: string,
  model: string,
  userId: string,
): Promise<number> {
  if (!text.trim()) return 0
  if (api.tokens && typeof api.tokens.countText === 'function') {
    try {
      const res = await api.tokens.countText(text, { model: model || undefined, userId })
      if (
        typeof res?.total_tokens === 'number' &&
        Number.isFinite(res.total_tokens) &&
        res.total_tokens >= 0
      ) {
        return Math.round(res.total_tokens)
      }
    } catch {
      // Fall back silently to fast local estimate if tokenizer is unavailable.
    }
  }
  return estimateTokens(text)
}

async function resolveHostMacros(
  api: SpindleAPI,
  messages: LlmMessageDTO[],
  chatId: string,
  characterId: string | null | undefined,
  userId: string,
): Promise<LlmMessageDTO[]> {
  if (!api.macros || typeof api.macros.resolve !== 'function') return messages
  const first = messages[0]
  if (!first || first.role !== 'system' || typeof first.content !== 'string') return messages
  if (!first.content.includes('{{')) return messages
  try {
    const res = await api.macros.resolve(first.content, {
      chatId,
      ...(characterId ? { characterId } : {}),
      userId,
      commit: false,
    })
    if (typeof res?.text === 'string' && res.text.trim()) {
      return [{ ...first, content: res.text }, ...messages.slice(1)]
    }
  } catch {
    // Non-fatal: keep Worldbuilder-resolved system prompt as-is.
  }
  return messages
}

async function collectRawStream(
  api: SpindleAPI,
  input: GenerationRequestDTO & { provider: string; model: string },
  signal: AbortSignal,
): Promise<RawGenerationOutput> {
  let content = ''
  let reasoning = ''
  let finish_reason: string | undefined
  let stop_details: RawGenerationOutput['stop_details']
  for await (const chunk of api.generate.rawStream(input)) {
    signal.throwIfAborted()
    if (chunk.type === 'token' && typeof chunk.token === 'string') content += chunk.token
    else if (chunk.type === 'reasoning' && typeof chunk.token === 'string') reasoning += chunk.token
    else if (chunk.type === 'done') {
      const done = chunk as unknown as RawGenerationOutput
      if (!content && typeof done.content === 'string') content = done.content
      if (!reasoning && typeof done.reasoning === 'string') reasoning = done.reasoning
      finish_reason = done.finish_reason ?? finish_reason
      stop_details = done.stop_details ?? stop_details
    }
  }
  return {
    content,
    ...(reasoning ? { reasoning } : {}),
    ...(finish_reason ? { finish_reason } : {}),
    ...(stop_details ? { stop_details } : {}),
  }
}

async function generateWithFallback(
  api: SpindleAPI,
  baseInput: GenerationRequestDTO & { provider: string; model: string },
  waveEntries: number,
  entryTokens: number,
  customMaxTokens: number,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted()
  const first = (await api.generate.raw(baseInput)) as RawGenerationOutput | undefined
  signal.throwIfAborted()
  const firstStripped =
    typeof first?.content === 'string'
      ? stripThinkingTags(first.content)
      : { visible: '', hadThinking: false }
  if (firstStripped.visible) return first!.content!

  if (isBlocked(first)) {
    const reason = stopReason(first)
    throw new Error(
      `The model filtered or refused this request${reason ? ` (${reason})` : ''}. Try adjusting your brief or choosing another model.`,
    )
  }

  const firstFinish = first?.finish_reason || ''
  const reasoningExhausted =
    Boolean(first?.reasoning?.trim()) || firstStripped.hadThinking || lengthFinish.test(firstFinish)
  api.log.warn(
    `Worldbuilder received empty text on initial generation (finish=${firstFinish || 'unknown'}, reasoning=${reasoningExhausted}); retrying with reasoning off.`,
  )

  const retryMax =
    customMaxTokens > 0
      ? customMaxTokens
      : Math.min(65536, Math.max(4096, 1024 + waveEntries * (Math.ceil(entryTokens * 1.4) + 160)))
  const retryInput: GenerationRequestDTO & { provider: string; model: string } = {
    ...baseInput,
    reasoning: { source: 'off' },
    parameters: {
      ...baseInput.parameters,
      max_tokens: retryMax,
    },
  }

  let second: RawGenerationOutput | undefined
  if (!reasoningExhausted && typeof api.generate.rawStream === 'function') {
    try {
      second = await collectRawStream(api, retryInput, signal)
    } catch (err) {
      if (signal.aborted) throw err
      second = (await api.generate.raw(retryInput)) as RawGenerationOutput | undefined
    }
  } else {
    second = (await api.generate.raw(retryInput)) as RawGenerationOutput | undefined
  }
  signal.throwIfAborted()
  const secondStripped =
    typeof second?.content === 'string'
      ? stripThinkingTags(second.content)
      : { visible: '', hadThinking: false }
  if (secondStripped.visible) return second!.content!

  if (isBlocked(second)) {
    const reason = stopReason(second)
    throw new Error(
      `The model filtered or refused this request${reason ? ` (${reason})` : ''}. Try adjusting your brief or choosing another model.`,
    )
  }

  const reason = stopReason(second) || stopReason(first)
  if (
    reasoningExhausted ||
    Boolean(second?.reasoning?.trim()) ||
    secondStripped.hadThinking ||
    lengthFinish.test(second?.finish_reason || '')
  ) {
    throw new Error(
      `The model spent its token budget on reasoning without returning entries${reason ? ` (${reason})` : ''}. Try raising Max output tokens, setting Thinking to Off, or choosing a smaller batch.`,
    )
  }
  throw new Error(
    `The model returned no text${reason ? ` (${reason})` : ''}. Try another model or a smaller batch.`,
  )
}

function bandDistance(
  tokens: number,
  target: number,
  min: number,
  max: number,
  mode: LengthMode,
  moment: Moment,
) {
  if (mode === 'ceiling') return Math.max(0, tokens - target)
  if (moment === 'capture') return Math.max(0, tokens - max)
  if (tokens < min) return min - tokens
  if (tokens > max) return tokens - max
  return 0
}

async function measureAndEnforceLength(
  api: SpindleAPI,
  rows: Draft[],
  opts: {
    targetTokens: number
    mode: LengthMode
    moment: Moment
    model: string
    userId: string
    connection: ConnectionProfileDTO
    customMaxTokens: number
    userSignal: AbortSignal
    waveSignal: AbortSignal
    onRefining?: () => void
  },
): Promise<Array<{ entry: Draft; tokens: number }>> {
  const measured = await Promise.all(
    rows.map(async (entry) => ({
      entry,
      tokens: await countExactTokens(api, entry.text, opts.model, opts.userId),
    })),
  )
  opts.userSignal.throwIfAborted()
  if (opts.mode === 'around') return measured

  const band = lengthBand(opts.targetTokens, opts.mode)
  const grace = opts.mode === 'ceiling' ? 0 : Math.max(15, Math.round(opts.targetTokens * 0.05))
  const offenders: Array<{ index: number; entry: Draft; measuredTokens: number; action: 'expand' | 'trim' }> =
    []
  measured.forEach((item, index) => {
    if (opts.mode === 'enforce' && opts.moment !== 'capture' && item.tokens < band.min - grace) {
      offenders.push({ index, entry: item.entry, measuredTokens: item.tokens, action: 'expand' })
    } else if (item.tokens > band.max + grace) {
      offenders.push({ index, entry: item.entry, measuredTokens: item.tokens, action: 'trim' })
    }
  })
  if (!offenders.length || opts.waveSignal.aborted) return measured

  opts.onRefining?.()
  try {
    const repairInput = {
      type: 'raw' as const,
      userId: opts.userId,
      connection_id: opts.connection.id,
      provider: opts.connection.provider,
      model: opts.model,
      messages: lengthRepairMessages(offenders, opts.targetTokens, opts.mode, opts.moment),
      reasoning: { source: 'off' as const },
      signal: opts.waveSignal,
      parameters: {
        max_tokens: outputBudget(
          offenders.length,
          opts.targetTokens,
          opts.connection,
          'off',
          opts.customMaxTokens,
        ),
      },
    }
    const raw = await generateWithFallback(
      api,
      repairInput,
      offenders.length,
      opts.targetTokens,
      opts.customMaxTokens,
      opts.waveSignal,
    )
    const parsed = JSON.parse(extractJsonObject(raw))?.entries
    if (!Array.isArray(parsed) || !parsed.length) return measured

    const byIdentity = new Map<string, any>()
    for (const row of parsed) {
      if (row && typeof row.category === 'string' && typeof row.title === 'string') {
        byIdentity.set(
          identity({ category: row.category as Category, title: row.title, text: '', keywords: [] }),
          row,
        )
      }
    }

    for (const target of offenders) {
      const key = identity(target.entry)
      let match = byIdentity.get(key)
      if (!match && offenders.length === 1 && parsed.length === 1) {
        const only = parsed[0]
        const sameCat = !only?.category || only.category === target.entry.category
        const sameTitle =
          !only?.title || only.title.trim().toLowerCase() === target.entry.title.trim().toLowerCase()
        if (sameCat && sameTitle) match = only
      }
      const candidateText = typeof match?.text === 'string' ? match.text.trim() : ''
      if (!candidateText) continue
      try {
        const candidateDraft = draft({ ...target.entry, text: candidateText })
        const nextTokens = await countExactTokens(api, candidateDraft.text, opts.model, opts.userId)
        const oldBand = bandDistance(
          target.measuredTokens,
          opts.targetTokens,
          band.min,
          band.max,
          opts.mode,
          opts.moment,
        )
        const newBand = bandDistance(
          nextTokens,
          opts.targetTokens,
          band.min,
          band.max,
          opts.mode,
          opts.moment,
        )
        const oldTarget = Math.abs(target.measuredTokens - opts.targetTokens)
        const newTarget = Math.abs(nextTokens - opts.targetTokens)
        if (newBand < oldBand || (newBand === oldBand && newTarget < oldTarget)) {
          measured[target.index] = { entry: candidateDraft, tokens: nextTokens }
        }
      } catch {
        continue
      }
    }
  } catch (err) {
    if (opts.userSignal.aborted) throw err
    // Non-fatal on wave timeout or repair parse error: keep the validated initial entries.
  }
  return measured
}

async function listAllBookEntries(
  api: SpindleAPI,
  bookId: string,
  userId: string,
): Promise<WorldBookEntryDTO[]> {
  const all: WorldBookEntryDTO[] = []
  let offset = 0
  const pageSize = 200
  const cap = 2000
  while (all.length < cap) {
    const page = await api.world_books.entries.list(bookId, { limit: pageSize, offset, userId })
    const batch = page.data ?? []
    all.push(...batch)
    if (batch.length < pageSize || all.length >= (page.total ?? all.length)) break
    offset += batch.length
  }
  return all
}

async function loadWorldBooks(
  api: SpindleAPI,
  card: CharacterDTO | null,
  userId: string,
): Promise<ExternalBookEntry[]> {
  check(
    api.world_books && typeof api.world_books.entries?.list === 'function',
    'Lumiverse World Books could not be read. Grant World Books permission in Extensions or turn off Lumiverse World Books in Story context.',
  )
  let globalIds: string[] = []
  try {
    if (typeof api.world_books.getGlobal === 'function') {
      globalIds = await api.world_books.getGlobal(userId)
    }
  } catch {
    // Some hosts may omit global lookup; still try character-attached books.
  }
  const bookIds = [...new Set([...(card?.world_book_ids ?? []), ...globalIds].filter(Boolean))]
  const out: ExternalBookEntry[] = []
  for (const bookId of bookIds) {
    let bookName = ''
    try {
      if (typeof api.world_books.get === 'function') {
        const book = await api.world_books.get(bookId, userId)
        if (book === null) continue // Skip dangling/deleted World Book references cleanly.
        bookName = book.name?.trim() || ''
      }
      const entries = await listAllBookEntries(api, bookId, userId)
      for (const entry of entries) {
        if (entry.disabled || !entry.content?.trim()) continue
        out.push({
          book: bookName,
          title: (entry.comment || '').trim(),
          text: entry.content.trim(),
          keywords: [...(entry.key ?? []), ...(entry.keysecondary ?? [])].filter(Boolean),
          constant: Boolean(entry.constant),
        })
      }
    } catch {
      throw new Error(
        'Lumiverse World Books could not be read. Grant World Books permission in Extensions or turn off Lumiverse World Books in Story context.',
      )
    }
  }
  return out
}

function defaultEra(b: Brief): string {
  if (b.era.trim()) return b.era.trim()
  if (b.moment === 'skip') return b.elapsed.trim() || 'After the time skip'
  if (b.moment === 'opening') return 'Before the opening'
  if (b.moment === 'capture') return 'Captured from chat'
  return 'Ongoing scene'
}

const defaultAuthorKeys = [
  'connection',
  'model',
  'reasoning',
  'freedom',
  'entryTokens',
  'lengthMode',
  'maxTokens',
  'contextTurns',
  'turnTokens',
  'loreTokens',
  'cardTokens',
  'cardExtras',
  'worldBooks',
  'cardExtrasTokens',
  'worldBookTokens',
] as const

const legacyAliasMap: Record<string, (typeof defaultAuthorKeys)[number]> = {
  turnChars: 'turnTokens',
  loreBudget: 'loreTokens',
  cardChars: 'cardTokens',
  cardExtrasChars: 'cardExtrasTokens',
  worldBookBudget: 'worldBookTokens',
}

function pickKnownDefaults(raw: Record<string, unknown>, validated: Author): Partial<Author> {
  const picked: Partial<Author> = {}
  for (const k of defaultAuthorKeys) {
    if (Object.hasOwn(raw, k) && raw[k] !== undefined) {
      ;(picked as Record<string, unknown>)[k] = validated[k]
    }
  }
  for (const [legacyKey, tokenKey] of Object.entries(legacyAliasMap)) {
    if (!Object.hasOwn(picked, tokenKey) && Object.hasOwn(raw, legacyKey) && raw[legacyKey] !== undefined) {
      ;(picked as Record<string, unknown>)[tokenKey] = validated[tokenKey]
    }
  }
  return picked
}

function authorFromBrief(b: Brief): Author {
  return {
    connection: b.connection,
    model: b.model,
    freedom: b.freedom,
    recent: b.recent,
    character: b.character,
    reasoning: b.reasoning,
    includeLore: b.includeLore,
    newInGeneration: b.newInGeneration,
    entryTokens: b.entryTokens,
    lengthMode: b.lengthMode,
    maxTokens: b.maxTokens,
    contextTurns: b.contextTurns,
    turnTokens: b.turnTokens,
    loreTokens: b.loreTokens,
    cardTokens: b.cardTokens,
    cardExtras: b.cardExtras,
    worldBooks: b.worldBooks,
    cardExtrasTokens: b.cardExtrasTokens,
    worldBookTokens: b.worldBookTokens,
  }
}

function commentBaseKey(comment: string): string {
  return comment.split(' · ')[0].trim().toLowerCase()
}

function withWaveTimeout(parentSignal: AbortSignal, ms: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController()
  const onParent = () => controller.abort(parentSignal.reason)
  if (parentSignal.aborted) {
    controller.abort(parentSignal.reason)
    return { signal: controller.signal, clear: () => {} }
  }
  parentSignal.addEventListener('abort', onParent, { once: true })
  const timer = setTimeout(() => controller.abort(new DOMException('Wave timeout', 'TimeoutError')), ms)
  return {
    signal: controller.signal,
    clear() {
      clearTimeout(timer)
      parentSignal.removeEventListener('abort', onParent)
    },
  }
}

export function register(api: SpindleAPI) {
  const writes = new Map<string, Promise<void>>()
  const jobs = new Map<string, { request: string; controller: AbortController }>()
  async function locked<T>(key: string, work: () => Promise<T>): Promise<T> {
    const next = (writes.get(key) ?? Promise.resolve()).then(work)
    const gate = next.then(
      () => {},
      () => {},
    )
    writes.set(key, gate)
    try {
      return await next
    } finally {
      if (writes.get(key) === gate) writes.delete(key)
    }
  }
  async function loadDefaults(userId: string): Promise<Partial<Author> | null> {
    try {
      if (!(await api.userStorage.exists(defaultsFile, userId))) return null
      const raw = await api.userStorage.getJson<Record<string, unknown>>(defaultsFile, { userId })
      if (!raw || typeof raw !== 'object') return null
      const validated = readAuthor(raw as Partial<Author>, false)
      return pickKnownDefaults(raw, validated)
    } catch {
      return null
    }
  }
  async function saveDefaultsPatch(userId: string, patch: Partial<Author>) {
    await locked(`${userId}:defaults`, async () => {
      try {
        const existing = (await loadDefaults(userId)) ?? {}
        const merged = readAuthor({ ...existing, ...patch }, false)
        const toStore = pickKnownDefaults({ ...existing, ...patch } as Record<string, unknown>, merged)
        await api.userStorage.setJson(defaultsFile, toStore, { userId, indent: 0 })
      } catch {
        // Non-fatal: per-chat storage still preserves the author settings.
      }
    })
  }
  async function load(chat: string, userId: string): Promise<World> {
    const path = worldFile(chat)
    const exists = await api.userStorage.exists(path, userId)
    const w = exists ? readStored(await api.userStorage.getJson(path, { userId })) : emptyWorld()
    if (!w.author.connection) {
      const defaults = await loadDefaults(userId)
      if (defaults) {
        w.author = readAuthor({ ...w.author, ...defaults }, false)
      }
    }
    return w
  }
  async function loadCardBooks(
    characterId: string | null | undefined,
    userId: string,
  ): Promise<{ characterName: string; attachedBooks: AttachedBook[]; booksWarning?: string }> {
    if (!characterId) return { characterName: '', attachedBooks: [] }
    try {
      const card = await api.characters.get(characterId, userId)
      if (!card) return { characterName: '', attachedBooks: [] }
      const ids = [...new Set((card.world_book_ids ?? []).filter(Boolean))]
      const attachedBooks: AttachedBook[] = []
      let permissionFailed = false
      if (ids.length && api.world_books && typeof api.world_books.get === 'function') {
        for (const bookId of ids) {
          try {
            const book = await api.world_books.get(bookId, userId)
            if (book) attachedBooks.push({ id: book.id, name: book.name || 'Untitled World Book' })
          } catch {
            permissionFailed = true
          }
        }
      } else if (ids.length) {
        permissionFailed = true
      }
      return {
        characterName: card.name || '',
        attachedBooks,
        ...(permissionFailed && !attachedBooks.length
          ? {
              booksWarning:
                'Grant World Books permission in Extensions to view or append to attached lorebooks.',
            }
          : {}),
      }
    } catch {
      return { characterName: '', attachedBooks: [] }
    }
  }
  function id() {
    check(
      api.uuid && (api.host.capabilities['uuid-v1'] ?? 0) >= 1,
      'Please update Lumiverse for Spindle UUID support.',
    )
    return api.uuid.v7()
  }
  function checkFolder(w: World, folderId: string | undefined) {
    check(folderId === undefined || w.folders.some((f) => f.id === folderId), 'That folder does not exist.')
  }
  async function mutate(w: World, action: Action, userId: string) {
    switch (action.type) {
      case 'saveFolder': {
        const folder = readFolder({ ...action, id: action.id ?? (await id()) })
        check(
          !w.folders.some((f) => f.id !== folder.id && folderKey(f.name) === folderKey(folder.name)),
          'A folder with that name already exists.',
        )
        if (action.id !== undefined) {
          const old = w.folders.find((f) => f.id === folder.id)
          check(old, conflict)
          Object.assign(old, folder)
        } else w.folders.unshift(folder)
        break
      }
      case 'deleteFolder': {
        check(
          w.folders.some((f) => f.id === action.id),
          conflict,
        )
        w.folders = w.folders.filter((f) => f.id !== action.id)
        for (const e of w.entries) if (e.folderId === action.id) delete e.folderId
        break
      }
      case 'save': {
        const data = draft(action.entry)
        checkFolder(w, data.folderId)
        check(
          !w.entries.some((e) => e.id !== action.id && identity(e) === identity(data)),
          'An entry with that title already exists in this category.',
        )
        if (action.id) {
          const old = w.entries.find((e) => e.id === action.id)
          check(old, conflict)
          const tok =
            old.text === data.text && typeof old.tokens === 'number'
              ? old.tokens
              : await countExactTokens(api, data.text, w.author.model, userId)
          Object.assign(old, data, { tokens: tok, folderId: data.folderId })
        } else {
          const tok = await countExactTokens(api, data.text, w.author.model, userId)
          w.entries.unshift({ ...data, id: await id(), origin: 'manual', tokens: tok })
        }
        break
      }
      case 'delete':
        check(
          w.entries.some((e) => e.id === action.id),
          conflict,
        )
        w.entries = w.entries.filter((e) => e.id !== action.id)
        break
      case 'dismiss':
        check(typeof action.key === 'string' && action.key.length < 500, 'Invalid suggestion.')
        w.dismissed = action.key
        break
      case 'preferences':
        w.prefs = preferences(action.prefs)
        break
      case 'worldMeta':
        check(
          typeof action.tone === 'string' && estimateTokens(action.tone) <= 200,
          'World tone must be at most 200 tokens.',
        )
        check(
          typeof action.customPreset === 'string' && estimateTokens(action.customPreset) <= 2500,
          'Custom writing preset must be at most 2,500 tokens.',
        )
        w.tone = action.tone.trim()
        w.customPreset = action.customPreset.trim()
        if (action.presetRules !== undefined) w.presetRules = readPresetRules(action.presetRules)
        break
      case 'bulk': {
        check(Array.isArray(action.ids) && action.ids.length > 0, 'Select at least one entry.')
        const { folderId } = action.patch
        if (folderId !== null) checkFolder(w, folderId)
        const targets = new Set(action.ids)
        let changed = 0
        for (const e of w.entries) {
          if (!targets.has(e.id)) continue
          if (folderId === null) delete e.folderId
          else if (folderId !== undefined) e.folderId = folderId
          if (typeof action.patch.enabled === 'boolean') e.enabled = action.patch.enabled
          if (typeof action.patch.inGeneration === 'boolean') e.inGeneration = action.patch.inGeneration
          if (typeof action.patch.pinned === 'boolean') e.pinned = action.patch.pinned
          changed++
        }
        check(changed > 0, conflict)
        break
      }
      case 'restore': {
        const prev = action.entry
        check(typeof prev?.id === 'string', 'Invalid entry to restore.')
        const data = draft(prev)
        const existing = w.entries.find((e) => e.id === prev.id)
        check(existing, conflict)
        Object.assign(existing, data, {
          folderId: existing.folderId,
          origin: prev.origin,
          batch: prev.batch,
          tokens: prev.tokens ?? estimateTokens(data.text),
        })
        break
      }
      case 'undo':
        check(action.batch && w.entries.some((e) => e.batch === action.batch), conflict)
        w.entries = w.entries.filter((e) => e.batch !== action.batch)
        break
      case 'import': {
        const folders = readFolders(action.folders)
        check(
          Array.isArray(action.entries) && (action.entries.length || folders.length),
          'Nothing to import.',
        )
        // Backup IDs belong to the source chat. Merge by name without recoloring local folders.
        const local = new Map(w.folders.map((f) => [folderKey(f.name), f.id]))
        const remap = new Map<string, string>()
        const before = w.folders.length
        for (const f of folders) {
          const match = local.get(folderKey(f.name))
          const destination = match ?? (await id())
          if (!match) w.folders.push({ ...f, id: destination })
          remap.set(f.id, destination)
        }
        const seen = new Set(w.entries.map(identity))
        const imported: Entry[] = []
        for (const row of action.entries) {
          const data = draft(row)
          if (data.folderId) {
            const destination = remap.get(data.folderId)
            check(destination, 'An imported entry references a missing folder.')
            data.folderId = destination
          }
          if (seen.has(identity(data))) continue
          seen.add(identity(data))
          imported.push({ ...data, id: await id(), origin: 'imported', tokens: estimateTokens(data.text) })
        }
        check(imported.length || w.folders.length > before, 'All of those entries and folders already exist.')
        w.entries.unshift(...imported)
        break
      }
      default:
        throw new Error('Unknown action.')
    }
  }

  async function handle(
    req: Request,
    userId: string,
    signal?: AbortSignal,
    emitProgress?: (p: Omit<ProgressMessage, 'type' | 'request' | 'chat'>) => void,
  ): Promise<Result> {
    const { chat, command } = req
    const key = `${userId}:${chat}`
    if (command.type === 'models') {
      check(api.connections.getModels, 'Model listing is unavailable. Enter a model ID instead.')
      const models = await api.connections.getModels(command.connection, userId)
      return { models: models.map((m) => ({ id: m.id, label: m.label || m.id })) }
    }
    if (command.type === 'saveAuthor') {
      await locked(key, async () => {
        const infoCheck = await api.chats.get(chat, userId)
        check(infoCheck && infoCheck.id === chat, 'Chat unavailable. Open a chat and grant Chats permission.')
        const w = await load(chat, userId)
        w.author = readAuthor({ ...w.author, ...command.author }, false)
        await api.userStorage.setJson(worldFile(chat), w, { userId, indent: 0 })
        await saveDefaultsPatch(userId, command.author)
      })
      return { ok: true }
    }
    if (command.type === 'saveWorldMeta') {
      await locked(key, async () => {
        const infoCheck = await api.chats.get(chat, userId)
        check(infoCheck && infoCheck.id === chat, 'Chat unavailable. Open a chat and grant Chats permission.')
        const w = await load(chat, userId)
        if (typeof command.tone === 'string') {
          check(estimateTokens(command.tone) <= 200, 'World tone must be at most 200 tokens.')
          w.tone = command.tone.trim()
        }
        if (typeof command.customPreset === 'string') {
          check(
            estimateTokens(command.customPreset) <= 2500,
            'Custom writing preset must be at most 2,500 tokens.',
          )
          w.customPreset = command.customPreset.trim()
        }
        if (command.presetRules !== undefined) {
          w.presetRules = readPresetRules(command.presetRules)
        }
        await api.userStorage.setJson(worldFile(chat), w, { userId, indent: 0 })
      })
      return { ok: true }
    }
    // Verify ownership before accessing message APIs, which take only a chat ID.
    const info = await api.chats.get(chat, userId)
    check(info && info.id === chat, 'Chat unavailable. Open a chat and grant Chats permission.')

    const desiredTail =
      command.type === 'generate'
        ? Math.max(16, (command.brief?.contextTurns ?? 12) + 8)
        : command.type === 'reroll'
          ? 48
          : 16
    let turns: Turn[] = []
    let warning = ''
    try {
      turns = (
        await api.chat.getMessages(chat, {
          tail: desiredTail,
          light: true,
          includeExtra: false,
          ownMetadataOnly: true,
        })
      ).filter((t) => !t.hidden && t.role !== 'system')
    } catch {
      warning = 'Recent turns unavailable. Check Chat Mutation permission for scene suggestions and preview.'
    }
    const previewTurns = turns.slice(-12)

    let cardMeta = await loadCardBooks(info.character_id, userId)
    function snapshot(world: World): Snapshot {
      return {
        world,
        name: info!.name || 'Untitled chat',
        characterName: cardMeta.characterName,
        attachedBooks: cardMeta.attachedBooks,
        ...(cardMeta.booksWarning ? { booksWarning: cardMeta.booksWarning } : {}),
        warning,
        suggestion:
          !warning && world.prefs.suggest
            ? suggest(previewTurns, !!world.entries.length, world.dismissed)
            : null,
        preview: recall(
          world,
          previewTurns.map((t) => t.content),
        ),
      }
    }
    if (command.type === 'load') {
      const current = await locked(key, () => load(chat, userId))
      return { snapshot: snapshot(current) }
    }

    if (command.type === 'exportBook') {
      check(
        api.world_books && typeof api.world_books.create === 'function',
        'World Book export requires World Books permission. Enable it in Lumiverse Extensions.',
      )
      const w = await locked(key, () => load(chat, userId))
      const list = command.includeDisabled ? w.entries : w.entries.filter((e) => e.enabled)
      check(list.length > 0, 'No entries available to export to a World Book.')

      const mode = command.mode === 'append' ? 'append' : 'create'
      if (mode === 'append') {
        const targetId = (command.targetBookId || '').trim()
        check(targetId, 'Choose an attached World Book to add entries to.')
        const existingBook = await api.world_books.get(targetId, userId)
        check(existingBook, 'That World Book is no longer available. Reload and choose another.')
        const existingEntries = await listAllBookEntries(api, existingBook.id, userId)
        const seenComments = new Set(
          existingEntries.map((item) => commentBaseKey(item.comment || '')).filter(Boolean),
        )
        const seenBodies = new Set(
          existingEntries.map((item) => (item.content || '').trim().toLowerCase()).filter(Boolean),
        )
        const minOrder = existingEntries.reduce(
          (low, item) => (typeof item.order_value === 'number' ? Math.min(low, item.order_value) : low),
          100,
        )
        let order = minOrder - 1
        let addedCount = 0
        let skipped = 0
        for (const e of list) {
          const comment = `[${names[e.category]}] ${e.title}${e.era ? ` · ${e.era}` : ''}`
          const base = commentBaseKey(comment)
          if (seenComments.has(base) || seenBodies.has(e.text.trim().toLowerCase())) {
            skipped++
            continue
          }
          const keys = [...new Set([e.title, ...e.keywords].filter(Boolean))]
          await api.world_books.entries.create(
            existingBook.id,
            {
              comment,
              key: keys,
              content: e.text,
              constant: e.pinned,
              disabled: !e.enabled,
              match_whole_words: true,
              order_value: order--,
            },
            userId,
          )
          seenComments.add(base)
          seenBodies.add(e.text.trim().toLowerCase())
          addedCount++
        }
        return {
          book: {
            id: existingBook.id,
            name: existingBook.name,
            count: addedCount,
            skipped,
            mode: 'append',
            attached: true,
          },
          refreshed: snapshot(w),
        }
      }

      const name = (command.name || '').trim().slice(0, 120) || `Worldbuilder · ${info.name || 'World'}`
      const book = await api.world_books.create(
        {
          name,
          description: `Exported from Worldbuilder (${info.name || 'chat'}).${w.tone ? ` Tone: ${w.tone}` : ''}`,
        },
        userId,
      )
      try {
        let order = 100
        for (const e of list) {
          const keys = [...new Set([e.title, ...e.keywords].filter(Boolean))]
          await api.world_books.entries.create(
            book.id,
            {
              comment: `[${names[e.category]}] ${e.title}${e.era ? ` · ${e.era}` : ''}`,
              key: keys,
              content: e.text,
              constant: e.pinned,
              disabled: !e.enabled,
              match_whole_words: true,
              order_value: order--,
            },
            userId,
          )
        }
      } catch (err) {
        if (typeof api.world_books.delete === 'function') {
          try {
            await api.world_books.delete(book.id, userId)
          } catch {
            // Best-effort rollback of incomplete World Book.
          }
        }
        throw err
      }
      let attached = false
      let attachWarning: string | undefined
      if (command.attachToCard && info.character_id && typeof api.characters.update === 'function') {
        try {
          const card = await api.characters.get(info.character_id, userId)
          if (card) {
            const nextIds = [...new Set([...(card.world_book_ids ?? []), book.id])]
            await api.characters.update(info.character_id, { world_book_ids: nextIds }, userId)
            attached = true
            cardMeta = await loadCardBooks(info.character_id, userId)
          }
        } catch {
          attachWarning =
            'The World Book was created, but could not be attached to the character card automatically.'
        }
      }
      return {
        book: {
          id: book.id,
          name: book.name,
          count: list.length,
          skipped: 0,
          mode: 'create',
          attached,
          ...(attachWarning ? { attachWarning } : {}),
        },
        refreshed: snapshot(w),
      }
    }

    async function commit(change: (w: World) => Promise<void>, revision: number, signal?: AbortSignal) {
      return locked(key, async () => {
        const w = await load(chat, userId)
        check(w.revision === revision, conflict)
        await change(w)
        signal?.throwIfAborted()
        w.revision++
        await api.userStorage.setJson(worldFile(chat), w, { userId, indent: 0 })
        return { snapshot: snapshot(w) }
      })
    }

    if (command.type !== 'generate' && command.type !== 'reroll') {
      return commit((w) => mutate(w, command, userId), command.revision)
    }

    check(signal, 'No generation session.')
    signal.throwIfAborted()
    const w = await locked(key, () => load(chat, userId))
    check(w.revision === command.revision, conflict)

    if (command.type === 'reroll') {
      const target = w.entries.find((e) => e.id === command.id)
      check(target, conflict)
      const previous = structuredClone(target)
      const a = w.author
      let connection: ConnectionProfileDTO | null = a.connection
        ? await api.connections.get(a.connection, userId)
        : null
      const fallbackUsed = !connection
      if (!connection) {
        const list = await api.connections.list(userId)
        connection = list.find((c) => c.is_default) ?? list[0] ?? null
      }
      check(connection, 'Save an LLM connection in Lumiverse to reroll entries.')
      const model = (!fallbackUsed && a.model) || connection.model
      check(model, 'Choose or enter a model ID in Generate lore first.')
      const card =
        (a.character || a.cardExtras || a.worldBooks) && info.character_id
          ? await api.characters.get(info.character_id, userId)
          : null
      const externalBooks = a.worldBooks ? await loadWorldBooks(api, card, userId) : undefined
      const waveGuard = withWaveTimeout(signal, WAVE_TIMEOUT_MS)
      try {
        const msgs = await resolveHostMacros(
          api,
          rerollMessages(w, target, a, turns, card, externalBooks),
          chat,
          info.character_id,
          userId,
        )
        const input = {
          type: 'raw' as const,
          userId,
          connection_id: connection.id,
          provider: connection.provider,
          model,
          messages: msgs,
          reasoning: reasoningOverride(a.reasoning),
          signal: waveGuard.signal,
          parameters: { max_tokens: outputBudget(1, a.entryTokens, connection, a.reasoning, a.maxTokens) },
        }
        const content = await generateWithFallback(
          api,
          input,
          1,
          a.entryTokens,
          a.maxTokens,
          waveGuard.signal,
        )
        const parsed = parseWaveEntries(
          content,
          { [target.category]: 1 },
          target.inGeneration,
          w.entries,
          target.era,
        )
        const [checked] = await measureAndEnforceLength(api, parsed, {
          targetTokens: a.entryTokens,
          mode: a.lengthMode,
          moment: 'scene',
          model,
          userId,
          connection,
          customMaxTokens: a.maxTokens,
          userSignal: signal,
          waveSignal: waveGuard.signal,
        })
        const res = await commit(
          async (current) => {
            const slot = current.entries.find((e) => e.id === target.id)
            check(slot, conflict)
            Object.assign(slot, {
              ...checked.entry,
              enabled: slot.enabled,
              pinned: slot.pinned,
              inGeneration: slot.inGeneration,
              era: slot.era,
              origin: 'generated' as const,
              tokens: checked.tokens,
            })
          },
          command.revision,
          signal,
        )
        return { ...res, previous }
      } finally {
        waveGuard.clear()
      }
    }

    const b = readBrief(command.brief)
    checkFolder(w, b.folderId)
    check(!b.recent || !warning, warning)
    const connection = await api.connections.get(b.connection, userId)
    check(connection, 'That connection is no longer available. Choose another saved connection.')
    const model = b.model || connection.model
    check(model, 'Choose or enter a model ID.')
    const card =
      (b.character || b.cardExtras || b.worldBooks) && info.character_id
        ? await api.characters.get(info.character_id, userId)
        : null
    const externalBooks = b.worldBooks ? await loadWorldBooks(api, card, userId) : undefined

    const totalRequested = b.categories.length * b.perCategory
    const maxPerWave = computeWaveSize(b, connection)
    const remaining: Record<Category, number> = { history: 0, characters: 0, groups: 0 }
    for (const c of b.categories) remaining[c] = b.perCategory

    const plans = []
    const planCopy = { ...remaining }
    while (true) {
      const next = planNextWave(planCopy, b.categories, maxPerWave)
      if (!next) break
      plans.push(next)
      for (const c of categories) planCopy[c] -= next.counts[c] ?? 0
    }
    const totalWaves = plans.length
    const era = defaultEra(b)
    const batch = await id()
    const workingWorld: World = structuredClone(w)
    const generatedAll: Entry[] = []
    let partialReason = ''
    let expectedRevision = command.revision
    let lastSnapshot: Snapshot | null = null
    let metaCommitted = false

    for (let waveIndex = 0; waveIndex < plans.length; waveIndex++) {
      if (signal.aborted) {
        partialReason = 'stopped'
        break
      }
      const plan = plans[waveIndex]
      const waveNum = waveIndex + 1
      if (totalWaves > 1) {
        emitProgress?.({
          completed: generatedAll.length,
          total: totalRequested,
          wave: waveNum,
          waves: totalWaves,
          phase: 'writing',
        })
      }

      const waveGuard = withWaveTimeout(signal, WAVE_TIMEOUT_MS)
      try {
        let parsedRows: Draft[] | null = null
        let lastErr: unknown
        const maxAttempts = totalWaves > 1 ? 2 : 1
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          const rawMsgs = generationMessages(workingWorld, b, turns, card, externalBooks, plan.counts, {
            wave: waveNum,
            waves: totalWaves,
            batch,
          })
          const msgs = await resolveHostMacros(api, rawMsgs, chat, info.character_id, userId)
          const input = {
            type: 'raw' as const,
            userId,
            connection_id: connection.id,
            provider: connection.provider,
            model,
            messages: msgs,
            reasoning: reasoningOverride(b.reasoning),
            signal: waveGuard.signal,
            parameters: {
              max_tokens: outputBudget(plan.total, b.entryTokens, connection, b.reasoning, b.maxTokens),
            },
          }
          const content = await generateWithFallback(
            api,
            input,
            plan.total,
            b.entryTokens,
            b.maxTokens,
            waveGuard.signal,
          )
          try {
            parsedRows = parseWaveEntries(content, plan.counts, b.newInGeneration, workingWorld.entries, era)
            break
          } catch (err) {
            lastErr = err
            if (attempt + 1 >= maxAttempts || waveGuard.signal.aborted) throw err
          }
        }
        if (!parsedRows) throw lastErr

        const finalized = await measureAndEnforceLength(api, parsedRows, {
          targetTokens: b.entryTokens,
          mode: b.lengthMode,
          moment: b.moment,
          model,
          userId,
          connection,
          customMaxTokens: b.maxTokens,
          userSignal: signal,
          waveSignal: waveGuard.signal,
          onRefining: () => {
            emitProgress?.({
              completed: generatedAll.length,
              total: totalRequested,
              wave: waveNum,
              waves: totalWaves,
              phase: 'refining',
            })
          },
        })

        signal.throwIfAborted()
        const waveEntries = await Promise.all(
          finalized.map(async ({ entry, tokens }) => ({
            ...entry,
            folderId: b.folderId,
            id: await id(),
            origin: 'generated' as const,
            batch,
            tokens,
          })),
        )
        signal.throwIfAborted()

        if (totalWaves > 1) {
          try {
            const committed = await commit(async (current) => {
              if (!metaCommitted) {
                current.author = authorFromBrief(b)
                current.tone = b.tone
                current.customPreset = b.customPreset
                current.presetRules = b.presetRules
                current.dismissed = snapshot(w).suggestion?.key ?? w.dismissed
                metaCommitted = true
              }
              current.entries.unshift(...waveEntries)
            }, expectedRevision)
            expectedRevision = committed.snapshot.world.revision
            lastSnapshot = committed.snapshot
          } catch (commitErr) {
            if (generatedAll.length > 0) {
              partialReason =
                commitErr instanceof Error && commitErr.message === conflict
                  ? 'world changed while generating'
                  : commitErr instanceof Error
                    ? commitErr.message
                    : 'could not save wave'
              break
            }
            throw commitErr
          }
        }

        generatedAll.push(...waveEntries)
        workingWorld.entries.unshift(...waveEntries)

        if (totalWaves > 1) {
          emitProgress?.({
            completed: generatedAll.length,
            total: totalRequested,
            wave: waveNum,
            waves: totalWaves,
            phase: 'writing',
          })
        }
      } catch (err) {
        if (generatedAll.length > 0) {
          partialReason = signal.aborted
            ? 'stopped'
            : (err instanceof Error ? err.message : 'wave failed')
                .replace(/\s*Nothing was added\./gi, '')
                .trim()
          break
        }
        throw err
      } finally {
        waveGuard.clear()
      }
    }

    if (!generatedAll.length) {
      if (signal.aborted) throw new Error('Generation stopped or timed out. No entries were added.')
      throw new Error('No entries were generated.')
    }

    if (totalWaves > 1) {
      const latest = await locked(key, () => load(chat, userId))
      const finalSnap =
        lastSnapshot && latest.revision === lastSnapshot.world.revision ? lastSnapshot : snapshot(latest)
      await saveDefaultsPatch(userId, authorFromBrief(b))
      return partialReason
        ? {
            snapshot: finalSnap,
            partial: { completed: generatedAll.length, total: totalRequested, reason: partialReason },
          }
        : { snapshot: finalSnap }
    }

    const res = await commit(
      async (current) => {
        current.author = authorFromBrief(b)
        current.tone = b.tone
        current.customPreset = b.customPreset
        current.presetRules = b.presetRules
        current.entries.unshift(...generatedAll)
        current.dismissed = snapshot(w).suggestion?.key ?? w.dismissed
      },
      command.revision,
      signal,
    )
    await saveDefaultsPatch(userId, res.snapshot.world.author)
    return res
  }

  async function dispatch(req: Request, userId: string, session?: string) {
    if (req.command.type !== 'generate' && req.command.type !== 'reroll') return handle(req, userId)
    // Track cancellation before even the first chat read. Never hold a write lock
    // during model work: the revision check protects the final commit instead.
    const key = `${userId}:${req.chat}`
    check(!jobs.has(key), 'This chat already has a generation in progress.')
    const controller = new AbortController()
    const { signal } = controller
    jobs.set(key, { request: req.request, controller })
    const emitProgress = (p: Omit<ProgressMessage, 'type' | 'request' | 'chat'>) => {
      const msg: ProgressMessage = { type: 'progress', request: req.request, chat: req.chat, ...p }
      api.sendToFrontend(msg, userId, session ? { frontendSessionId: session } : undefined)
    }
    try {
      return await handle(req, userId, signal, emitProgress)
    } catch (error) {
      if (
        signal.aborted &&
        (!(error instanceof Error) || error.name === 'AbortError' || error.name === 'TimeoutError')
      ) {
        throw new Error('Generation stopped or timed out. No entries were added.')
      }
      throw error
    } finally {
      jobs.delete(key)
    }
  }

  api.onFrontendMessage(async (payload, userId, session) => {
    const req = payload as Request & { cancel?: boolean }
    if (!userId || !req || !validId(req.chat) || !validId(req.request)) return
    if (req.cancel) {
      const job = jobs.get(`${userId}:${req.chat}`)
      if (job?.request === req.request) job.controller.abort()
      return
    }
    let reply: Reply
    const target = { request: req.request, chat: req.chat }
    try {
      reply = { ...target, ...(await dispatch(req, userId, session)) }
    } catch (error) {
      const message =
        error instanceof Error ? error.message.slice(0, 400) : 'Worldbuilder could not complete the request.'
      reply = { ...target, error: message }
    }
    api.sendToFrontend(reply, userId, session ? { frontendSessionId: session } : undefined)
  })

  api.registerInterceptor(async (messages, ctx) => {
    if (!ctx.userId || !validId(ctx.chatId) || ctx.generationType === 'quiet') return messages
    try {
      return inject(await load(ctx.chatId, ctx.userId), messages)
    } catch {
      api.log.warn('Worldbuilder could not load this world. Continuing without lore.')
      return messages
    }
  }, 100)
}
