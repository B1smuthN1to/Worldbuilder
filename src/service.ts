import type { SpindleAPI } from 'lumiverse-spindle-types'
import { check, draft, emptyWorld, identity, parseEntries, preferences, readBrief, readStored } from './world'
import type { Action, Entry, Reply, Request, Result, Snapshot, World } from './world'
import { suggest, type Turn } from './moments'
import { inject, recall } from './recall'
import { generationMessages } from './generation'

const validId = (id: string) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(id)
const worldFile = (id: string) => `worlds/${id}.json`
const conflict = 'This world has changed. Reload it before trying again.'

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
  async function load(chat: string, userId: string): Promise<World> {
    const path = worldFile(chat)
    if (!(await api.userStorage.exists(path, userId))) return emptyWorld()
    return readStored(await api.userStorage.getJson(path, { userId }))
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
    // Verify ownership before accessing message APIs, which take only a chat ID.
    const info = await api.chats.get(chat, userId)
    check(info && info.id === chat, 'Chat unavailable. Open a chat and grant Chats permission.')
    let turns: Turn[] = []
    let warning = ''
    try {
      turns = (
        await api.chat.getMessages(chat, {
          tail: 16,
          light: true,
          includeExtra: false,
          ownMetadataOnly: true,
        })
      )
        .filter((t) => !t.hidden && t.role !== 'system')
        .slice(-12)
    } catch {
      warning = 'Recent turns unavailable. Check Chat Mutation permission for scene suggestions and preview.'
    }
    function snapshot(world: World): Snapshot {
      return {
        world,
        name: info!.name || 'Untitled chat',
        warning,
        suggestion:
          !warning && world.prefs.suggest ? suggest(turns, !!world.entries.length, world.dismissed) : null,
        preview: recall(
          world,
          turns.map((t) => t.content),
        ),
      }
    }
    if (command.type === 'load') return { snapshot: snapshot(await load(chat, userId)) }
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
    if (command.type !== 'generate') return commit((w) => mutate(w, command), command.revision)

    check(signal, 'No generation session.')
    signal.throwIfAborted()
    const b = readBrief(command.brief)
    check(!b.recent || !warning, warning)
    const w = await load(chat, userId)
    check(w.revision === command.revision, conflict)
    const connection = await api.connections.get(b.connection, userId)
    check(connection, 'That connection is no longer available. Choose another saved connection.')
    const model = b.model || connection.model
    check(model, 'Choose or enter a model ID.')
    const card = b.character && info.character_id ? await api.characters.get(info.character_id, userId) : null
    // Spindle raw dispatch uses the top-level model, not a saved profile update.
    const input = {
      type: 'raw' as const,
      userId,
      connection_id: connection.id,
      provider: connection.provider,
      model,
      messages: generationMessages(w, b, turns, card),
      signal,
      parameters: { max_tokens: 1000 + b.categories.length * b.perCategory * 400 },
    }
    signal.throwIfAborted()
    const result = (await api.generate.raw(input)) as { content?: string }
    signal.throwIfAborted()
    check(
      typeof result?.content === 'string' && result.content.trim(),
      'The model returned no text. Try another model or a smaller batch.',
    )
    const rows = parseEntries(result.content, b, w.entries)
    const batch = await id()
    const added = await Promise.all(
      rows.map(async (row) => ({ ...row, id: await id(), origin: 'generated' as const, batch })),
    )
    return await commit(
      async (current) => {
        current.author = {
          connection: b.connection,
          model: b.model,
          freedom: b.freedom,
          recent: b.recent,
          character: b.character,
        }
        current.entries.unshift(...added)
        current.dismissed = snapshot(w).suggestion?.key ?? w.dismissed
      },
      command.revision,
      signal,
    )
  }

  async function dispatch(req: Request, userId: string) {
    if (req.command.type !== 'generate') return handle(req, userId)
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
