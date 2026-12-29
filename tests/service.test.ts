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
  const calls: any[] = []
  const books: any[] = []
  const state: {
    unreadable: boolean
    chatReads: number
    canReadChat: boolean
    reasoningEffort?: string
    raw: (input?: any) => Promise<any>
    rawStream?: (input?: any) => AsyncGenerator<any, void, unknown>
  } = { unreadable: false, chatReads: 0, canReadChat: true, raw: async () => payload }
  const api = {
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
        world_book_ids: ['char-book'],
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
        list: async (bookId: string) => ({
          data:
            bookId === 'char-book'
              ? [
                  {
                    id: 'c1',
                    comment: 'Tide Bell',
                    content: 'Rings at low water.',
                    key: ['bell'],
                    keysecondary: [],
                    constant: true,
                    disabled: false,
                  },
                  {
                    id: 'c2',
                    comment: 'Disabled Entry',
                    content: 'Should be skipped.',
                    key: ['skip'],
                    keysecondary: [],
                    constant: true,
                    disabled: true,
                  },
                ]
              : [
                  {
                    id: 'g1',
                    comment: 'Sea Law',
                    content: 'All ships share salt.',
                    key: ['salt'],
                    keysecondary: [],
                    constant: false,
                    disabled: false,
                  },
                ],
          total: 2,
        }),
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
    sendToFrontend: (reply: Reply, user: string, opts: { frontendSessionId: string }) => {
      expect(user).toBeTruthy()
      expect(opts.frontendSessionId).toBe('only-this-tab')
      replies.set(reply.request, reply)
    },
  }
  register(api as unknown as SpindleAPI)
  return {
    calls,
    db,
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

  // Export to native Lumiverse World Book
  const exported = await f.request({
    type: 'exportBook',
    revision: 4,
    name: 'Amber Vale Book',
    includeDisabled: false,
  })
  if (!('book' in exported)) throw new Error('Expected book export')
  expect(exported.book).toMatchObject({ name: 'Amber Vale Book', count: 1 })
  expect(f.books[0].entries[0]).toMatchObject({ constant: true, disabled: false })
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
