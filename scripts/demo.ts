// This offline fixture is never imported by the extension.
import { emptyWorld, type Category, type Entry, type Reply, type Request, type World } from '../src/world'
import type { SpindleAPI, SpindleFrontendContext } from 'lumiverse-spindle-types'
import type { Turn } from '../src/moments'

declare function startBackend(api: unknown): void
declare function setup(ctx: SpindleFrontendContext): () => void
let serial = 0
const uuid = () => `demo-${++serial}`
const worlds = new Map<string, World>()
function sample(category: Category, title: string, text: string, keywords: string[], pinned = false): Entry {
  return { category, title, text, keywords, pinned, id: uuid(), origin: 'manual', enabled: true }
}
worlds.set('worlds/valley.json', {
  ...emptyWorld(),
  entries: [
    sample(
      'history',
      'The Winter of Two Rivers',
      'When the glass dam split, the Vale woke to a second river. Even now, maps printed before the flood sell for twice the price of new ones.',
      ['dam', 'flood', 'Vale'],
      true,
    ),
    sample(
      'characters',
      'Mara Venn, the Ferrymaker',
      'Mara builds boats from the doors of drowned houses. Before each launch, she asks the old owners which bank the boat should call home.',
      ['Mara', 'ferry'],
    ),
    sample(
      'groups',
      'The Copper Wardens',
      'The Wardens keep the lanterns along the eastern bank. They light one extra lamp for every traveler who fails to return.',
      ['Wardens', 'lanterns'],
    ),
    sample(
      'history',
      'A Treaty in Salt',
      'Each year the hill villages renew the crossing rights by pouring salt into the spring where the first bridge stood.',
      ['treaty', 'bridge'],
    ),
    sample(
      'characters',
      'Sol of the North Gate',
      'The gatekeeper is the only person still paid in old river coins. He knows what lies beneath the tollhouse.',
      ['Sol', 'tollhouse'],
    ),
    sample(
      'groups',
      'The Reed Choir',
      'Children of the western marshes learn river depths by song. A change in the melody can save a flatboat from grounding.',
      ['choir', 'marshes'],
    ),
  ],
})
const turns: Record<string, Turn[]> = {
  valley: [
    'I reached the landing.',
    'Mara was waiting by the ferry.',
    'We took shelter.',
    'Three months later, the Wardens lit the lanterns.',
  ].map((content, i) => ({ content, id: `t${i}`, role: i % 2 ? 'assistant' : 'user' })),
  opening: [{ content: 'The river has run dry.', id: 'a', role: 'assistant' }],
}
const profiles = [
  { id: 'one', name: 'Storyteller', model: 'sample-model', is_default: true },
  { id: 'two', name: 'Archivist', model: 'other-model' },
]
const example = {
  history: [
    'The Bell Tax',
    'A second bridge required a second bell. The guild taxed ferry passengers for it until Mara cut the clapper free and hung it at the landing.',
  ],
  characters: [
    'Orin the Ringer',
    'Orin still strikes the iron frame at dusk. The Wardens pay him in oil, but he saves the last measure for Mara.',
  ],
  groups: [
    'The Guild of Sounders',
    'The Sounders once warned ferry crews of fog. They now debate whether to replace the missing bell or return the tolls.',
  ],
}
let chat: string | null = 'valley'
let receive: Parameters<SpindleAPI['onFrontendMessage']>[0]
let intercept: Function
const listeners = new Map<string, Set<() => void>>()
const on = (event: string, fn: () => void) => {
  if (!listeners.has(event)) listeners.set(event, new Set())
  listeners.get(event)!.add(fn)
  return () => listeners.get(event)?.delete(fn)
}
const emit = (event: string) => listeners.get(event)?.forEach((fn) => fn())
const front = new Set<(r: Reply) => void>()
const demo = {
  switchChat(id: string | null) {
    chat = id
    emit('CHAT_SWITCHED')
  },
  signal: emit,
  worlds,
  turns,
  delay: 350,
  transport: 0,
  calls: [] as any[],
  broken: false,
  listeners: () => [...listeners.values()].reduce((s, a) => s + a.size, 0) + front.size,
  intercept: (turns: unknown[]) =>
    intercept(turns, { userId: 'preview', chatId: chat, generationType: 'normal' }),
  remove: () => {},
  mount: () => {},
}
Object.assign(window, { demo })
startBackend({
  host: { capabilities: { 'uuid-v1': 1 } },
  uuid: { v7: async () => uuid() },
  userStorage: {
    exists: async (p: string) => worlds.has(p),
    getJson: async (p: string) => structuredClone(worlds.get(p)),
    setJson: async (p: string, w: World) => worlds.set(p, structuredClone(w)),
  },
  chats: {
    get: async (id: string) => ({
      id,
      character_id: 'mara',
      name: id === 'valley' ? 'The Amber Vale' : 'River’s End',
    }),
  },
  chat: { getMessages: async (id: string) => turns[id] },
  characters: {
    get: async () => ({
      name: 'Mara',
      description: 'A ferrymaker',
      personality: 'Patient',
      scenario: 'The crossing',
    }),
  },
  connections: {
    get: async (id: string) => profiles.find((p) => p.id === id),
    getModels: async () => [{ id: 'alternate', label: 'Alternate writer' }],
  },
  generate: {
    raw: async (input: any) => {
      demo.calls.push(input)
      await new Promise((r) => setTimeout(r, demo.delay))
      if (demo.broken) return { content: 'not json' }
      const match = input.messages[0].content.match(/Write exactly (\d+).*categories only: (.+?) \(/)
      const entries = (match[2].split(', ') as Category[]).flatMap((category) =>
        Array.from({ length: Number(match[1]) }, (_, i) => ({
          category,
          title:
            example[category][0] + (demo.calls.length > 1 || i ? ` · ${demo.calls.length}.${i + 1}` : ''),
          text: example[category][1],
          keywords: ['Mara', 'Wardens'],
        })),
      )
      return { content: JSON.stringify({ entries }) }
    },
  },
  onFrontendMessage: (fn: typeof receive) => {
    receive = fn
  },
  registerInterceptor: (fn: Function) => {
    intercept = fn
  },
  sendToFrontend: (r: Reply) =>
    setTimeout(() => front.forEach((fn) => fn(structuredClone(r))), demo.transport),
  log: console,
})
const root = document.getElementById('drawer')!
const ctx = {
  host: { capabilities: { 'frontend-uuid-v1': 1 } },
  uuid: { v4: uuid },
  getActiveChat: () => ({ chatId: chat }),
  ui: {
    registerDrawerTab: () => ({
      root,
      setBadge: (v: string) => (root.dataset.badge = v || ''),
      onActivate: (fn: () => void) => on('activate', fn),
      destroy: () => {},
      activate: () => emit('activate'),
    }),
    registerInputBarAction: () => ({
      setEnabled: () => {},
      setLabel: () => {},
      onClick: (fn: () => void) => on('click', fn),
      destroy: () => {},
    }),
  },
  connections: { list: async () => profiles },
  events: { on },
  sendToBackend: (req: Request) => receive(structuredClone(req), 'preview', 'main'),
  onBackendMessage: (fn: (r: Reply) => void) => {
    front.add(fn)
    return () => front.delete(fn)
  },
} as unknown as SpindleFrontendContext
demo.mount = () => {
  demo.remove = setup(ctx)
}
demo.mount()
document.querySelector('select')!.onchange = (e) =>
  demo.switchChat((e.target as HTMLSelectElement).value || null)
