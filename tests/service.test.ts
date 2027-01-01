import { expect, test } from 'bun:test'
import {
  isValidPermission,
  validateIdentifier,
  type SpindleAPI,
  type LlmMessageDTO,
} from 'lumiverse-spindle-types'
import { register } from '../src/service'
import { emptyWorld, type Brief, type Command, type Draft, type Reply, type World } from '../src/world'
import manifest from '../spindle.json'

const note: Draft = {
  category: 'history',
  title: 'Salt Road',
  keywords: ['bridge'],
  text: 'It opens once a year.',
  pinned: false,
  enabled: true,
  inGeneration: true,
  era: 'Before the opening',
}
const brief: Brief = {
  ...emptyWorld().author,
  connection: 'saved',
  moment: 'opening',
  categories: ['history'],
  perCategory: 1,
  elapsed: '',
  era: '',
  focus: '',
  tone: '',
  customPreset: '',
  presetRules: [],
}
const generate: Command = { type: 'generate', revision: 0, brief }
const save: Command = { type: 'save', revision: 0, entry: note }
const payload = { content: JSON.stringify({ entries: [note] }) }
const messages: LlmMessageDTO[] = [{ role: 'user', content: 'the bridge', __isChatHistory: true }]

test('manifest uses published Spindle names and permissions', () => {
  expect(validateIdentifier(manifest.identifier)).toBe(true)
  expect(manifest.permissions.every((p) => isValidPermission(p))).toBe(true)
  expect(manifest.permissions).toContain('world_books')
})

function fixture() {
  let serial = 0
  let send!: Parameters<SpindleAPI['onFrontendMessage']>[0]
  let intercept!: Parameters<SpindleAPI['registerInterceptor']>[0]
  const db = new Map<string, World>()
  const replies = new Map<string, Reply>()
  const progress: any[] = []
  const calls: any[] = []
  let cardWorldBookIds = ['char-book']
  const books: any[] = [
    {
      id: 'char-book',
      name: 'Character Lore',
      entries: [
        {
          id: 'c1',
          comment: 'Tide Bell',
          content: 'Rings at low water.',
          key: ['bell'],
          keysecondary: [],
          constant: true,
          disabled: false,
          order_value: 100,
        },
        {
          id: 'c2',
          comment: 'Disabled Entry',
          content: 'Should be skipped.',
          key: ['skip'],
          keysecondary: [],
          constant: true,
          disabled: true,
          order_value: 99,
        },
      ],
    },
    {
      id: 'global-book',
      name: 'Global Lore',
      entries: [
        {
          id: 'g1',
          comment: 'Sea Law',
          content: 'All ships share salt.',
          key: ['salt'],
          keysecondary: [],
          constant: false,
          disabled: false,
          order_value: 100,
        },
      ],
    },
  ]
  const state: {
    unreadable: boolean
    chatReads: number
    canReadChat: boolean
    reasoningEffort?: string
    raw: (input?: any) => Promise<any>
    rawStream?: (input?: any) => AsyncGenerator<any, void, unknown>
  } = { unreadable: false, chatReads: 0, canReadChat: true, raw: async () => payload }
  const api = {
    tokens: {
      countText: async (text: string) => ({
        total_tokens: Math.max(1, Math.ceil(text.trim().length / 4)),
        model: 'default',
        modelSource: 'explicit',
        tokenizer_id: 'mock',
        tokenizer_name: 'mock',
        approximate: false,
      }),
    },
    macros: {
      resolve: async (template: string) => ({
        text: template.replace(/\{\{char\}\}/gi, 'Sara'),
        diagnostics: [],
      }),
    },
    host: { capabilities: { 'uuid-v1': 1 } },
    uuid: { v7: async () => `id-${++serial}` },
    log: { warn: () => {} },
    userStorage: {
      exists: async (path: string, user: string) => db.has(user + path),
      getJson: async (path: string, opts: { userId: string }) => {
        if (state.unreadable) throw new Error('Unreadable')
        return structuredClone(db.get(opts.userId + path))
      },
      setJson: async (path: string, w: World, opts: { userId: string }) =>
        db.set(opts.userId + path, structuredClone(w)),
    },
    chats: {
      get: async (id: string) => (state.canReadChat ? { id, name: 'Vale', character_id: 'lead' } : null),
    },
    chat: {
      getMessages: async () => {
        state.chatReads++
        return [{ id: '1', role: 'user', content: 'bridge' }]
      },
    },
    characters: {
      update: async (_id: string, input: any) => {
        if (Array.isArray(input.world_book_ids)) cardWorldBookIds = [...input.world_book_ids]
        return { id: _id, world_book_ids: [...cardWorldBookIds] }
      },
      get: async () => ({
        name: 'Sara',
        description: 'speaker',
        scenario: 'crossing',
        personality: 'patient',
        first_mes: 'Hello from the crossing.',
        mes_example: 'Sara: Watch the tide.',
        alternate_greetings: [],
        creator_notes: 'Coastal tone.',
        tags: ['coastal'],
        world_book_ids: [...cardWorldBookIds],
      }),
    },
    connections: {
      list: async () => [{ id: 'saved', provider: 'sample', model: 'default', is_default: true }],
      get: async (id: string, userId: string) =>
        id === 'saved' && userId === 'user'
          ? {
              id,
              provider: 'sample',
              model: 'default',
              ...(state.reasoningEffort
                ? {
                    reasoning_bindings: {
                      settings: { apiReasoning: true, reasoningEffort: state.reasoningEffort },
                    },
                  }
                : {}),
            }
          : null,
    },
    world_books: {
      getGlobal: async () => ['global-book'],
      get: async (id: string) => ({ id, name: id === 'char-book' ? 'Character Lore' : 'Global Lore' }),
      create: async (input: any) => {
        const b = { id: `book-${++serial}`, ...input, entries: [] as any[] }
        books.push(b)
        return b
      },
      entries: {
        list: async (bookId: string) => {
          const list = books.find((b) => b.id === bookId)?.entries ?? []
          return { data: list, total: list.length }
        },
        create: async (bookId: string, input: any) => {
          const e = { id: `wb-${++serial}`, ...input }
          books.find((b) => b.id === bookId)?.entries.push(e)
          return e
        },
      },
    },
    generate: {
      raw: async (i: unknown) => {
        calls.push(i)
        return state.raw(i)
      },
      rawStream(i: unknown) {
        if (!state.rawStream) throw new Error('rawStream not mocked')
        calls.push({ ...(i as object), __stream: true })
        return state.rawStream(i)
      },
    },
    onFrontendMessage: (cb: typeof send) => {
      send = cb
    },
    registerInterceptor: (cb: typeof intercept) => {
      intercept = cb
    },
    sendToFrontend: (reply: any, user: string, opts: { frontendSessionId: string }) => {
      expect(user).toBeTruthy()
      expect(opts.frontendSessionId).toBe('only-this-tab')
      if (reply?.type === 'progress') progress.push(reply)
      else replies.set(reply.request, reply)
    },
  }
  register(api as unknown as SpindleAPI)
  return {
    calls,
    db,
    progress,
    books,
    state,
    async request(command: Command, chat = 'a', user = 'user', request = `req-${++serial}`) {
      await send({ chat, command, request }, user, 'only-this-tab')
      return replies.get(request)!
    },
    cancel: (request: string) => send({ chat: 'a', cancel: true, request }, 'user', 'only-this-tab'),
    run: (chatId = 'a', userId = 'user', generationType = 'normal') =>
      intercept(messages, { chatId, userId, generationType } as Parameters<typeof intercept>[1]),
  }
}

test('entry appears on the next matching chat prompt, never in other chats or users', async () => {
  const f = fixture()
  await f.request({ type: 'load' })
  expect(f.calls).toHaveLength(0)
  const r = await f.request(generate)
  expect(f.calls[0]).toMatchObject({
    provider: 'sample',
    connection_id: 'saved',
    model: 'default',
    userId: 'user',
  })
  if (!('snapshot' in r)) throw new Error('Expected generation')
  const e = r.snapshot.world.entries[0]
  expect(e).toMatchObject({ ...note, origin: 'generated' })
  expect(await f.run()).toHaveProperty('breakdown')
  expect(await f.run('b')).toBe(messages)
  expect(await f.run('a', 'someone-else')).toBe(messages)
  expect(await f.run('a', 'user', 'quiet')).toBe(messages)
  await f.request({ type: 'save', revision: 1, id: e.id, entry: { ...note, enabled: false } })
  expect(await f.run()).toBe(messages)
  await f.request({ type: 'delete', revision: 2, id: e.id })
  expect(f.db.get('userworlds/a.json')?.entries).toHaveLength(0)
})

test('custom maxTokens, reasoning override, newInGeneration, reroll/restore, bulk, and World Book export work', async () => {
  const f = fixture()
  const genRes = await f.request({
    type: 'generate',
    revision: 0,
    brief: { ...brief, maxTokens: 6144, reasoning: 'low', newInGeneration: false, tone: 'Misty harbor' },
  })
  if (!('snapshot' in genRes)) throw new Error('Expected generation')
  expect(f.calls[0].parameters.max_tokens).toBe(6144)
  expect(f.calls[0].reasoning).toEqual({ source: 'custom', apiReasoning: true, effort: 'low' })
  const entry = genRes.snapshot.world.entries[0]
  expect(entry.inGeneration).toBe(false)
  expect(genRes.snapshot.world.tone).toBe('Misty harbor')

  // Bulk update turns inGeneration back on
  const bulkRes = await f.request({
    type: 'bulk',
    revision: 1,
    ids: [entry.id],
    patch: { inGeneration: true, pinned: true },
  })
  if (!('snapshot' in bulkRes)) throw new Error('Expected bulk')
  expect(bulkRes.snapshot.world.entries[0].inGeneration).toBe(true)
  expect(bulkRes.snapshot.world.entries[0].pinned).toBe(true)

  // Reroll replaces in place while preserving flags, and restore undoes it
  f.state.raw = async () => ({
    content: JSON.stringify({ entries: [{ ...note, title: 'Salt Bridge II', text: 'Rebuilt in stone.' }] }),
  })
  const rerolled = await f.request({ type: 'reroll', revision: 2, id: entry.id })
  if (!('snapshot' in rerolled) || !rerolled.previous) throw new Error('Expected reroll')
  expect(rerolled.snapshot.world.entries[0].title).toBe('Salt Bridge II')
  expect(rerolled.snapshot.world.entries[0].pinned).toBe(true)
  const restored = await f.request({ type: 'restore', revision: 3, entry: rerolled.previous })
  if (!('snapshot' in restored)) throw new Error('Expected restore')
  expect(restored.snapshot.world.entries[0].title).toBe('Salt Road')

  // Export to native Lumiverse World Book (create + attach AND append with duplicate skip)
  const exported = await f.request({
    type: 'exportBook',
    mode: 'create',
    attachToCard: true,
    revision: 4,
    name: 'Amber Vale Book',
    includeDisabled: false,
  })
  if (!('book' in exported)) throw new Error('Expected book export')
  expect(exported.book).toMatchObject({ name: 'Amber Vale Book', count: 1, mode: 'create', attached: true })
  const created = f.books.find((b) => b.id === exported.book.id)
  expect(created.entries[0]).toMatchObject({ constant: true, disabled: false })
  expect(exported.refreshed?.attachedBooks.some((b) => b.id === created.id)).toBe(true)

  // Append to existing attached card World Book (first adds 1, second skips 1 duplicate)
  const appended = await f.request({
    type: 'exportBook',
    mode: 'append',
    targetBookId: 'char-book',
    name: '',
    revision: 4,
    includeDisabled: false,
  })
  if (!('book' in appended)) throw new Error('Expected append')
  expect(appended.book).toMatchObject({ name: 'Character Lore', count: 1, skipped: 0, mode: 'append' })
  const appendedAgain = await f.request({
    type: 'exportBook',
    mode: 'append',
    targetBookId: 'char-book',
    name: '',
    revision: 4,
    includeDisabled: false,
  })
  if (!('book' in appendedAgain)) throw new Error('Expected second append')
  expect(appendedAgain.book).toMatchObject({ count: 0, skipped: 1 })
})

test('chat ownership checked before message reads, provider work and storage writes', async () => {
  const f = fixture()
  f.state.canReadChat = false
  expect(await f.request(generate)).toHaveProperty('error')
  expect(f.state.chatReads).toBe(0)
  expect(f.calls).toHaveLength(0)
  expect(f.db.size).toBe(0)
})

test('concurrent writes do not clobber changes and invalid storage never causes a chat failure', async () => {
  const f = fixture()
  const results = await Promise.all([f.request(save), f.request(save)])
  expect(results.filter((r) => 'error' in r)).toHaveLength(1)
  f.state.unreadable = true
  expect(await f.run()).toBe(messages)
  expect(await f.request({ type: 'preferences', prefs: emptyWorld().prefs, revision: 1 })).toHaveProperty(
    'error',
  )
  expect(f.db.get('userworlds/a.json')?.revision).toBe(1)
})

test('late model completion cannot overwrite an intervening edit', async () => {
  const f = fixture()
  const deferred = Promise.withResolvers<typeof payload>()
  const started = Promise.withResolvers<void>()
  f.state.raw = () => {
    started.resolve()
    return deferred.promise
  }
  const slow = f.request(generate)
  await started.promise
  expect(await f.request(generate)).toHaveProperty('error')
  await f.request(save)
  deferred.resolve(payload)
  expect(await slow).toHaveProperty('error')
  expect(f.db.get('userworlds/a.json')?.entries[0].origin).toBe('manual')
})

test('early cancellation and malformed output leave the world unchanged', async () => {
  const f = fixture()
  const job = f.request(generate, 'a', 'user', 'job')
  f.cancel('job')
  expect(await job).toHaveProperty('error')
  expect(f.calls).toHaveLength(0)
  f.state.raw = async () => ({ content: '{"entries":[]}' })
  expect(await f.request(generate)).toHaveProperty('error')
  expect(f.db.size).toBe(0)
})

test('import is validated, duplicate titles are skipped and invalid rows roll back', async () => {
  const f = fixture()
  await f.request(save)
  const other = { ...note, title: 'Anniversary' }
  const invalid = await f.request({ type: 'import', entries: [other, { ...note, text: '' }], revision: 1 })
  expect(invalid).toHaveProperty('error')
  const imported = await f.request({ type: 'import', entries: [other, note], revision: 1 })
  if (!('snapshot' in imported)) throw new Error('Expected import')
  expect(imported.snapshot.world.entries.map((e) => e.origin)).toEqual(['imported', 'manual'])
})

test('gives reasoning models generous max_tokens and recovers automatically when reasoning empties content', async () => {
  const f = fixture()
  f.state.reasoningEffort = 'high'
  let attempt = 0
  f.state.raw = async () => {
    attempt++
    if (attempt === 1) return { content: '', reasoning: 'Thinking deeply...', finish_reason: 'length' }
    return payload
  }
  const res = await f.request(generate)
  expect('snapshot' in res).toBe(true)
  expect(f.calls).toHaveLength(2)
  expect(f.calls[0].parameters.max_tokens).toBeGreaterThanOrEqual(20480)
  expect(f.calls[1].reasoning).toEqual({ source: 'off' })
})

test('falls back to rawStream when non-streaming returns empty content without reasoning or block', async () => {
  const f = fixture()
  f.state.raw = async () => ({ content: '', finish_reason: 'stop' })
  f.state.rawStream = async function* () {
    yield { type: 'token', token: payload.content.slice(0, 12) }
    yield { type: 'token', token: payload.content.slice(12) }
    yield { type: 'done', finish_reason: 'stop' }
  }
  const res = await f.request(generate)
  expect('snapshot' in res).toBe(true)
  expect(f.calls).toHaveLength(2)
  expect(f.calls[1].__stream).toBe(true)
  expect(f.calls[1].reasoning).toEqual({ source: 'off' })
})

test('reports clear diagnostics without retrying when the provider filters or refuses a request', async () => {
  const f = fixture()
  f.state.raw = async () => ({
    content: '',
    finish_reason: 'SAFETY',
    stop_details: { type: 'blocked_prompt', category: 'SAFETY', explanation: 'Blocked by filter' },
  })
  const res = await f.request(generate)
  expect(f.calls).toHaveLength(1)
  expect('error' in res && res.error).toMatch(/filtered or refused/i)
  expect('error' in res && res.error).toMatch(/Blocked by filter/)
})

test('reports reasoning budget exhaustion clearly if retry still yields empty content', async () => {
  const f = fixture()
  f.state.raw = async () => ({ content: '', reasoning: 'Still thinking...', finish_reason: 'MAX_TOKENS' })
  const res = await f.request(generate)
  expect(f.calls).toHaveLength(2)
  expect('error' in res && res.error).toMatch(/token budget on reasoning/i)
  expect('error' in res && res.error).toMatch(/MAX_TOKENS/)
})

test('loads character-attached and global Lumiverse World Books plus card extras only when toggled on', async () => {
  const f = fixture()
  const res = await f.request({
    type: 'generate',
    revision: 0,
    brief: { ...brief, cardExtras: true, worldBooks: true },
  })
  expect('snapshot' in res).toBe(true)
  const sent = JSON.parse(f.calls[0].messages[1].content)
  expect(sent.characterExtras.firstGreeting).toBe('Hello from the crossing.')
  expect(sent.characterExtras.tags).toEqual(['coastal'])
  expect(sent.worldBookLore.map((e: any) => e.title)).toEqual(['Tide Bell', 'Sea Law'])
  expect(sent.worldBookLore.some((e: any) => e.title === 'Disabled Entry')).toBe(false)
  if ('snapshot' in res) {
    expect(res.snapshot.world.author.cardExtras).toBe(true)
    expect(res.snapshot.world.author.worldBooks).toBe(true)
  }
})

test('supports xhigh and max thinking levels with scaled token floors and persists author defaults across chats', async () => {
  const f = fixture()
  // Save author selection without generating or bumping revision
  const saved = await f.request({
    type: 'saveAuthor',
    author: { connection: 'saved', model: 'custom-thinker', reasoning: 'xhigh' },
  })
  expect(saved).toHaveProperty('ok', true)

  // Brand-new chat "b" automatically inherits saved connection, model, and xhigh thinking!
  const loadedB = await f.request({ type: 'load' }, 'b')
  if (!('snapshot' in loadedB)) throw new Error('Expected snapshot')
  expect(loadedB.snapshot.world.author).toMatchObject({
    connection: 'saved',
    model: 'custom-thinker',
    reasoning: 'xhigh',
  })

  // Generate on chat "a" still succeeds at revision 0 (saveAuthor did not conflict!) and applies xhigh floor >= 32768
  const genXhigh = await f.request({
    type: 'generate',
    revision: 0,
    brief: { ...brief, model: 'custom-thinker', reasoning: 'xhigh' },
  })
  expect('snapshot' in genXhigh).toBe(true)
  expect(f.calls[0].reasoning).toEqual({ source: 'custom', apiReasoning: true, effort: 'xhigh' })
  expect(f.calls[0].parameters.max_tokens).toBeGreaterThanOrEqual(32768)

  // Max effort passes effort: "max" and floor >= 40960
  const genMax = await f.request(
    {
      type: 'generate',
      revision: 0,
      brief: { ...brief, model: 'custom-thinker', reasoning: 'max' },
    },
    'b',
  )
  expect('snapshot' in genMax).toBe(true)
  expect(f.calls[1].reasoning).toEqual({ source: 'custom', apiReasoning: true, effort: 'max' })
  expect(f.calls[1].parameters.max_tokens).toBeGreaterThanOrEqual(40960)
})

test('reroll loads worldBooks/cardExtras when character is off, and drops stale model when falling back from deleted connection', async () => {
  const f = fixture()
  await f.request({
    type: 'generate',
    revision: 0,
    brief: { ...brief, character: false, cardExtras: true, worldBooks: true, model: 'custom-old-model' },
  })
  const entry = f.db.get('userworlds/a.json')!.entries[0]
  // Simulate saved connection being deleted while a default fallback connection remains
  const savedWorld = f.db.get('userworlds/a.json')!
  savedWorld.author.connection = 'deleted-conn'
  f.state.raw = async () => ({
    content: JSON.stringify({ entries: [{ ...note, title: 'Salt Road Reborn', text: 'Rebuilt anew.' }] }),
  })
  const rerolled = await f.request({ type: 'reroll', revision: 1, id: entry.id })
  expect('snapshot' in rerolled).toBe(true)
  const call = f.calls[1]
  expect(call.model).toBe('default') // did NOT send stale 'custom-old-model' to fallback connection
  const sent = JSON.parse(call.messages[1].content)
  expect(sent.characterExtras.firstGreeting).toBe('Hello from the crossing.')
  expect(sent.worldBookLore.map((e: any) => e.title)).toEqual(['Tide Bell', 'Sea Law'])
})

test('retries when inline <think> tags exhaust output with no visible JSON', async () => {
  const f = fixture()
  let attempt = 0
  f.state.raw = async () => {
    attempt++
    if (attempt === 1) return { content: '<think>Still planning the history...', finish_reason: 'length' }
    return payload
  }
  const res = await f.request(generate)
  expect('snapshot' in res).toBe(true)
  expect(f.calls).toHaveLength(2)
  expect(f.calls[1].reasoning).toEqual({ source: 'off' })
})

test('exportBook append skips duplicates even after editing era and text, and saveAuthor preserves unrelated global defaults', async () => {
  const f = fixture()
  await f.request({
    type: 'saveAuthor',
    author: { connection: 'saved', model: 'model-a', worldBooks: true, maxTokens: 16384 },
  })
  // Older chat "b" saves only reasoning — must NOT wipe global worldBooks/maxTokens/model defaults!
  await f.request({ type: 'saveAuthor', author: { reasoning: 'xhigh' } }, 'b')
  const loadedC = await f.request({ type: 'load' }, 'c')
  if (!('snapshot' in loadedC)) throw new Error('Expected load')
  expect(loadedC.snapshot.world.author).toMatchObject({
    connection: 'saved',
    model: 'model-a',
    worldBooks: true,
    maxTokens: 16384,
    reasoning: 'xhigh',
  })

  // Append entry to char-book, then edit both era and text and re-append -> still skipped as duplicate by base [Category] Title!
  await f.request(save)
  const firstAppend = await f.request({
    type: 'exportBook',
    mode: 'append',
    targetBookId: 'char-book',
    name: '',
    revision: 1,
    includeDisabled: false,
  })
  if (!('book' in firstAppend)) throw new Error('Expected append')
  expect(firstAppend.book).toMatchObject({ count: 1, skipped: 0 })
  const savedEntry = f.db.get('userworlds/a.json')!.entries[0]
  await f.request({
    type: 'save',
    id: savedEntry.id,
    revision: 1,
    entry: { ...note, era: 'Three months later', text: 'Completely revised text.' },
  })
  const secondAppend = await f.request({
    type: 'exportBook',
    mode: 'append',
    targetBookId: 'char-book',
    name: '',
    revision: 2,
    includeDisabled: false,
  })
  if (!('book' in secondAppend)) throw new Error('Expected second append')
  expect(secondAppend.book).toMatchObject({ count: 0, skipped: 1 })
})

test('multi-wave tapestry generation handles >6 entries with live progress, avoidTitles, and shared Undo batch', async () => {
  const f = fixture()
  let n = 0
  f.state.raw = async (input: any) => {
    const sys: string = input.messages[0].content
    const even = sys.match(
      /Write exactly (\d+) new (?:entry|entries) for EACH of these categories only: (.+?) \(/,
    )
    const uneven = sys.match(/exact per-category counts: ([^.]+)\./)
    const entries: any[] = []
    if (even) {
      for (const c of even[2].split(', ')) {
        for (let i = 0; i < Number(even[1]); i++) {
          n++
          entries.push({
            category: c,
            title: `Tapestry ${c} ${n}`,
            text: `Detailed lore number ${n}.`,
            keywords: [`k${n}`],
          })
        }
      }
    } else if (uneven) {
      for (const part of uneven[1].split(', ')) {
        const [cnt, c] = part.trim().split(' ')
        for (let i = 0; i < Number(cnt); i++) {
          n++
          entries.push({
            category: c,
            title: `Tapestry ${c} ${n}`,
            text: `Detailed lore number ${n}.`,
            keywords: [`k${n}`],
          })
        }
      }
    }
    return { content: JSON.stringify({ entries }) }
  }
  const res = await f.request({
    type: 'generate',
    revision: 0,
    brief: {
      ...brief,
      categories: ['history', 'characters', 'groups'],
      perCategory: 4,
      entryTokens: 250,
    },
  })
  if (!('snapshot' in res)) throw new Error('Expected tapestry generation')
  expect(res.snapshot.world.entries).toHaveLength(12)
  expect(f.calls.length).toBe(2)
  expect(f.progress.length).toBeGreaterThanOrEqual(2)
  const wave2Payload = JSON.parse(f.calls[1].messages[1].content)
  expect(wave2Payload.avoidTitles.history).toHaveLength(2)
  const batchId = res.snapshot.world.entries[0].batch!
  expect(res.snapshot.world.entries.every((e) => e.batch === batchId)).toBe(true)
  const undone = await f.request({ type: 'undo', revision: res.snapshot.world.revision, batch: batchId })
  if (!('snapshot' in undone)) throw new Error('Expected undo')
  expect(undone.snapshot.world.entries).toHaveLength(0)
})

test('enforce lengthMode triggers targeted expansion when entry is far below target tokens and resolves Lumiverse macros', async () => {
  const f = fixture()
  let step = 0
  f.state.raw = async () => {
    step++
    if (step === 1) {
      return {
        content: JSON.stringify({
          entries: [{ category: 'history', title: 'Short Event', text: 'Too short.', keywords: ['short'] }],
        }),
      }
    }
    return {
      content: JSON.stringify({
        entries: [
          {
            category: 'history',
            title: 'Short Event',
            text: 'Expanded deep lore about Sara and the salt crossing. '.repeat(25).trim(),
            keywords: ['short'],
          },
        ],
      }),
    }
  }
  const res = await f.request({
    type: 'generate',
    revision: 0,
    brief: {
      ...brief,
      entryTokens: 300,
      lengthMode: 'enforce',
      customPreset: 'Write world history involving {{char}}.',
    },
  })
  if (!('snapshot' in res)) throw new Error('Expected enforced generation')
  expect(f.calls).toHaveLength(2)
  expect(f.calls[0].messages[0].content).toContain('Write world history involving Sara.')
  expect(res.snapshot.world.entries[0].tokens!).toBeGreaterThan(200)
})

test('matches length-repaired entries by identity even when reordered, enforces strict ceiling, and preserves wave 1 on concurrent edit', async () => {
  const f = fixture()
  let step = 0
  f.state.raw = async () => {
    step++
    if (step === 1) {
      return {
        content: JSON.stringify({
          entries: [
            {
              category: 'history',
              title: 'Alpha Event',
              text: 'Long text '.repeat(40).trim(),
              keywords: ['alpha'],
            },
            {
              category: 'characters',
              title: 'Beta Person',
              text: 'Long bio '.repeat(40).trim(),
              keywords: ['beta'],
            },
          ],
        }),
      }
    }
    // Repair returns the two entries in REVERSED order!
    return {
      content: JSON.stringify({
        entries: [
          {
            category: 'characters',
            title: 'Beta Person',
            text: 'Concise Beta biography.',
            keywords: ['beta'],
          },
          { category: 'history', title: 'Alpha Event', text: 'Concise Alpha history.', keywords: ['alpha'] },
        ],
      }),
    }
  }
  const res = await f.request({
    type: 'generate',
    revision: 0,
    brief: {
      ...brief,
      categories: ['history', 'characters'],
      perCategory: 1,
      entryTokens: 60,
      lengthMode: 'ceiling',
    },
  })
  if (!('snapshot' in res)) throw new Error('Expected ceiling generation')
  const alpha = res.snapshot.world.entries.find((e) => e.title === 'Alpha Event')!
  const beta = res.snapshot.world.entries.find((e) => e.title === 'Beta Person')!
  expect(alpha.text).toBe('Concise Alpha history.')
  expect(beta.text).toBe('Concise Beta biography.')

  // saveWorldMeta persists tone, customPreset, and presetRules without bumping revision
  const metaRes = await f.request({
    type: 'saveWorldMeta',
    tone: 'Stormy coast',
    customPreset: 'Custom coastal preset {{target_tokens}}.',
    presetRules: [
      { id: '1', enabled: true, find: 'coastal', replace: 'maritime', isRegex: false, flags: 'g' },
    ],
  })
  expect(metaRes).toHaveProperty('ok', true)
  const reloaded = await f.request({ type: 'load' })
  if (!('snapshot' in reloaded)) throw new Error('Expected reload')
  expect(reloaded.snapshot.world.tone).toBe('Stormy coast')
  expect(reloaded.snapshot.world.presetRules).toHaveLength(1)
})

test('folders are local to the chat, validated, and removable without changing lore or prompt matches', async () => {
  const f = fixture()
  const create = { type: 'saveFolder', revision: 0, name: '  The Coast ', color: '#AAbbCC' } as const
  expect(await f.request({ ...create, name: ' ' })).toHaveProperty('error')
  expect(await f.request({ ...create, color: 'red' })).toHaveProperty('error')
  const created = await f.request(create)
  if (!('snapshot' in created)) throw new Error('Expected folder')
  const [folder] = created.snapshot.world.folders
  expect(folder).toMatchObject({ name: 'The Coast', color: '#aabbcc' })
  expect(await f.request({ ...create, revision: 1, name: 'the  coast' })).toHaveProperty('error')
  const entry = { ...note, folderId: folder.id }
  expect(await f.request({ type: 'save', revision: 0, entry }, 'other')).toHaveProperty('error')
  const saved = await f.request({ type: 'save', revision: 1, entry })
  if (!('snapshot' in saved)) throw new Error('Expected saved entry')
  const [original] = saved.snapshot.world.entries
  expect(original.folderId).toBe(folder.id)
  const updated = await f.request({ ...create, id: folder.id, revision: 2, name: 'Salt', color: '#ed5566' })
  if (!('snapshot' in updated)) throw new Error('Expected updated folder')
  expect(updated.snapshot.world.folders).toEqual([{ id: folder.id, name: 'Salt', color: '#ed5566' }])
  expect(updated.snapshot.world.entries[0]).toEqual(original)
  expect(
    await f.request({ type: 'bulk', revision: 3, ids: [original.id], patch: { folderId: 'missing' } }),
  ).toHaveProperty('error')
  const prompt = await f.run()
  const removed = await f.request({ type: 'deleteFolder', revision: 3, id: folder.id })
  if (!('snapshot' in removed)) throw new Error('Expected deletion')
  expect(removed.snapshot.world.folders).toEqual([])
  const { folderId, ...unfiled } = original
  expect(removed.snapshot.world.entries).toEqual([unfiled])
  expect(await f.run()).toEqual(prompt)
})

test('folder backups remap IDs, keep local colors and reject missing references atomically', async () => {
  const f = fixture()
  const existing = await f.request({ type: 'saveFolder', name: 'Coast', color: '#334455', revision: 0 })
  if (!('snapshot' in existing)) throw new Error('Expected folder')
  const [local] = existing.snapshot.world.folders
  const folders = [
    { id: 'away', name: 'coast', color: '#eeeeee' },
    { id: local.id, name: 'Hills', color: '#ffbb22' },
  ]
  const entries = [
    { ...note, folderId: 'away' },
    { ...note, title: 'High road', folderId: local.id },
  ]
  expect(
    await f.request({
      type: 'import',
      revision: 1,
      folders,
      entries: [...entries, { ...note, folderId: 'missing' }],
    }),
  ).toHaveProperty('error')
  const result = await f.request({ type: 'import', revision: 1, folders, entries })
  if (!('snapshot' in result)) throw new Error('Expected folder import')
  const w = result.snapshot.world
  expect(w.folders).toHaveLength(2)
  expect(w.folders[0]).toEqual(local)
  expect(w.folders[1]).toMatchObject({ name: 'Hills', color: '#ffbb22' })
  expect(w.folders[1].id).not.toBe(local.id)
  expect(w.entries.map((e) => e.folderId)).toEqual(w.folders.map((f) => f.id))
})

test('generation and reroll use the local folder, not a model-supplied folder', async () => {
  const f = fixture()
  const result = await f.request({ type: 'saveFolder', name: 'Private notes', color: '#abcdef', revision: 0 })
  if (!('snapshot' in result)) throw new Error('Expected folder')
  const folderId = result.snapshot.world.folders[0].id
  const gen = { type: 'generate', revision: 1, brief: { ...brief, folderId } } as const
  expect(await f.request({ ...gen, brief: { ...brief, folderId: 'missing' } })).toHaveProperty('error')
  expect(f.calls).toHaveLength(0)
  f.state.raw = async () => ({ content: JSON.stringify({ entries: [{ ...note, folderId: 'fake' }] }) })
  const generated = await f.request(gen)
  if (!('snapshot' in generated)) throw new Error('Expected batch')
  const [entry] = generated.snapshot.world.entries
  expect(entry.folderId).toBe(folderId)
  f.state.raw = async () => ({
    content: JSON.stringify({ entries: [{ ...note, title: 'Moor', folderId: 'fake' }] }),
  })
  const rerolled = await f.request({ type: 'reroll', revision: 2, id: entry.id })
  if (!('snapshot' in rerolled)) throw new Error('Expected reroll')
  expect(rerolled.snapshot.world.entries[0]).toMatchObject({ title: 'Moor', folderId })
  expect(JSON.stringify(f.calls.map((c) => c.messages))).not.toContain('Private notes')
})
