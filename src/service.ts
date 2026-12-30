import type {
  CharacterDTO,
  ConnectionProfileDTO,
  GenerationReasoningOverrideDTO,
  GenerationRequestDTO,
  SpindleAPI,
  WorldBookEntryDTO,
} from 'lumiverse-spindle-types'
import {
  check,
  draft,
  emptyWorld,
  identity,
  names,
  parseEntries,
  preferences,
  readAuthor,
  readBrief,
  readStored,
} from './world'
import type {
  Action,
  AttachedBook,
  Author,
  Brief,
  Entry,
  ReasoningMode,
  Reply,
  Request,
  Result,
  Snapshot,
  World,
} from './world'
import { suggest, type Turn } from './moments'
import { inject, recall } from './recall'
import { generationMessages, rerollMessages, type ExternalBookEntry } from './generation'

const validId = (id: string) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(id)
const worldFile = (id: string) => `worlds/${id}.json`
const defaultsFile = 'author-defaults.json'
const conflict = 'This world has changed. Reload it before trying again.'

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

function outputBudget(
  totalEntries: number,
  connection: ConnectionProfileDTO,
  mode: ReasoningMode,
  customMaxTokens: number,
): number {
  if (customMaxTokens > 0) return customMaxTokens
  const base = 2048 + totalEntries * 600
  if (mode === 'off') return Math.max(4096, base)
  const bound = connection.reasoning_bindings?.settings as
    | { apiReasoning?: boolean; reasoningEffort?: string }
    | undefined
  const effort = mode !== 'inherit' ? mode : bound?.apiReasoning ? bound.reasoningEffort : undefined
  const floor =
    effort === 'max'
      ? 40960
      : effort === 'xhigh'
        ? 32768
        : effort === 'high'
          ? 20480
          : effort === 'medium'
            ? 12288
            : 8192
  return Math.max(floor, base)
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
  totalEntries: number,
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

  const retryInput: GenerationRequestDTO & { provider: string; model: string } = {
    ...baseInput,
    reasoning: { source: 'off' },
    parameters: {
      ...baseInput.parameters,
      max_tokens: customMaxTokens > 0 ? customMaxTokens : Math.max(4096, 2048 + totalEntries * 600),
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
  'maxTokens',
  'contextTurns',
  'turnChars',
  'loreBudget',
  'cardChars',
  'cardExtras',
  'worldBooks',
  'cardExtrasChars',
  'worldBookBudget',
] as const

function pickKnownDefaults(raw: Record<string, unknown>, validated: Author): Partial<Author> {
  const picked: Partial<Author> = {}
  for (const k of defaultAuthorKeys) {
    if (Object.hasOwn(raw, k) && raw[k] !== undefined) {
      ;(picked as Record<string, unknown>)[k] = validated[k]
    }
  }
  return picked
}

function commentBaseKey(comment: string): string {
  return comment.split(' · ')[0].trim().toLowerCase()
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
  async function mutate(w: World, action: Action) {
    switch (action.type) {
      case 'save': {
        const data = draft(action.entry)
        check(
          !w.entries.some((e) => e.id !== action.id && identity(e) === identity(data)),
          'An entry with that title already exists in this category.',
        )
        if (action.id) {
          const old = w.entries.find((e) => e.id === action.id)
          check(old, conflict)
          Object.assign(old, data)
        } else {
          w.entries.unshift({ ...data, id: await id(), origin: 'manual' })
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
        check(typeof action.tone === 'string' && action.tone.trim().length <= 600, 'World tone is too long.')
        check(
          typeof action.customPreset === 'string' && action.customPreset.trim().length <= 8000,
          'Custom writing preset is too long.',
        )
        w.tone = action.tone.trim()
        w.customPreset = action.customPreset.trim()
        break
      case 'bulk': {
        check(Array.isArray(action.ids) && action.ids.length > 0, 'Select at least one entry.')
        const targets = new Set(action.ids)
        let changed = 0
        for (const e of w.entries) {
          if (!targets.has(e.id)) continue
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
        Object.assign(existing, data, { origin: prev.origin, batch: prev.batch })
        break
      }
      case 'undo':
        check(action.batch && w.entries.some((e) => e.batch === action.batch), conflict)
        w.entries = w.entries.filter((e) => e.batch !== action.batch)
        break
      case 'import': {
        check(Array.isArray(action.entries) && action.entries.length > 0, 'No entries to import.')
        const seen = new Set(w.entries.map(identity))
        const imported: Entry[] = []
        for (const row of action.entries) {
          const data = draft(row)
          if (seen.has(identity(data))) continue
          seen.add(identity(data))
          imported.push({ ...data, id: await id(), origin: 'imported' })
        }
        check(imported.length, 'All of those titles already exist.')
        w.entries.unshift(...imported)
        break
      }
      default:
        throw new Error('Unknown action.')
    }
  }

  async function handle(req: Request, userId: string, signal?: AbortSignal): Promise<Result> {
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
      return commit((w) => mutate(w, command), command.revision)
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
      const input = {
        type: 'raw' as const,
        userId,
        connection_id: connection.id,
        provider: connection.provider,
        model,
        messages: rerollMessages(w, target, a, turns, card, externalBooks),
        reasoning: reasoningOverride(a.reasoning),
        signal,
        parameters: { max_tokens: outputBudget(1, connection, a.reasoning, a.maxTokens) },
      }
      const content = await generateWithFallback(api, input, 1, a.maxTokens, signal)
      const [replacement] = parseEntries(
        content,
        { categories: [target.category], perCategory: 1, newInGeneration: target.inGeneration },
        w.entries,
        target.era,
      )
      const res = await commit(
        async (current) => {
          const slot = current.entries.find((e) => e.id === target.id)
          check(slot, conflict)
          Object.assign(slot, {
            ...replacement,
            enabled: slot.enabled,
            pinned: slot.pinned,
            inGeneration: slot.inGeneration,
            era: slot.era,
            origin: 'generated' as const,
          })
        },
        command.revision,
        signal,
      )
      return { ...res, previous }
    }

    const b = readBrief(command.brief)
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
    const totalEntries = b.categories.length * b.perCategory
    // Spindle raw dispatch uses the top-level model, not a saved profile update.
    const input = {
      type: 'raw' as const,
      userId,
      connection_id: connection.id,
      provider: connection.provider,
      model,
      messages: generationMessages(w, b, turns, card, externalBooks),
      reasoning: reasoningOverride(b.reasoning),
      signal,
      parameters: { max_tokens: outputBudget(totalEntries, connection, b.reasoning, b.maxTokens) },
    }
    const content = await generateWithFallback(api, input, totalEntries, b.maxTokens, signal)
    const era = defaultEra(b)
    const rows = parseEntries(content, b, w.entries, era)
    const batch = await id()
    const added = await Promise.all(
      rows.map(async (row) => ({ ...row, id: await id(), origin: 'generated' as const, batch })),
    )
    const res = await commit(
      async (current) => {
        current.author = {
          connection: b.connection,
          model: b.model,
          freedom: b.freedom,
          recent: b.recent,
          character: b.character,
          reasoning: b.reasoning,
          includeLore: b.includeLore,
          newInGeneration: b.newInGeneration,
          maxTokens: b.maxTokens,
          contextTurns: b.contextTurns,
          turnChars: b.turnChars,
          loreBudget: b.loreBudget,
          cardChars: b.cardChars,
          cardExtras: b.cardExtras,
          worldBooks: b.worldBooks,
          cardExtrasChars: b.cardExtrasChars,
          worldBookBudget: b.worldBookBudget,
        }
        current.tone = b.tone
        current.customPreset = b.customPreset
        current.entries.unshift(...added)
        current.dismissed = snapshot(w).suggestion?.key ?? w.dismissed
      },
      command.revision,
      signal,
    )
    await saveDefaultsPatch(userId, res.snapshot.world.author)
    return res
  }

  async function dispatch(req: Request, userId: string) {
    if (req.command.type !== 'generate' && req.command.type !== 'reroll') return handle(req, userId)
    // Track cancellation before even the first chat read. Never hold a write lock
    // during model work: the revision check protects the final commit instead.
    const key = `${userId}:${req.chat}`
    check(!jobs.has(key), 'This chat already has a generation in progress.')
    const controller = new AbortController()
    const { signal } = controller
    jobs.set(key, { request: req.request, controller })
    const timer = setTimeout(() => controller.abort(), 150_000)
    try {
      return await handle(req, userId, signal)
    } catch (error) {
      if (signal.aborted) throw new Error('Generation stopped or timed out. No entries were added.')
      throw error
    } finally {
      clearTimeout(timer)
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
      reply = { ...target, ...(await dispatch(req, userId)) }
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
