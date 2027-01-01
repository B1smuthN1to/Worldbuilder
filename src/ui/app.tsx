import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type {
  Action,
  Author,
  BookResult,
  Command,
  Draft,
  Entry,
  Folder,
  PresetRule,
  ProgressMessage,
  Result,
  Snapshot,
} from '../world'
import { IconButton } from './common'
import { Library, clearFilters, matchesFilters, type LibraryView, type Page } from './library'
import { Icon } from './icons'
import { Generator, type Connection } from './generator'
import { FolderEditor } from './folders'
import { Editor } from './editor'
import { Settings, type ThemeMode } from './settings'

type Props = {
  chat: string | null
  sequence: number
  send: (chat: string, command: Command, onProgress?: (p: ProgressMessage) => void) => Promise<Result>
  connections: () => Promise<Connection[]>
  cancel: (chat: string) => void
  indicate: (s: Snapshot['suggestion']) => void
  theme: ThemeMode
  resolvedTheme: 'light' | 'dark'
  setTheme: (next: ThemeMode) => void
  scrollTop: () => void
}
type Notice = { message: string; batch?: string; restore?: Entry }
export function App({
  chat,
  sequence,
  send,
  connections,
  cancel,
  indicate,
  theme,
  resolvedTheme,
  setTheme,
  scrollTop,
}: Props) {
  const [data, setData] = useState<Snapshot>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<Notice>()
  const [page, setPage] = useState<Page>('library')
  const [folder, setFolder] = useState<Folder>()
  const [editing, edit] = useState<Entry>()
  const [initialDraft, setInitialDraft] = useState<Draft>()
  const [seed, setSeed] = useState<Entry>()
  const [focusTarget, setFocusTarget] = useState<{ id: string; seq: number } | null>(null)
  const [view, setView] = useState<LibraryView>({ ...clearFilters, timeline: false })
  const [pending, setPending] = useState<Action['type']>()
  const busy = !!pending
  const [progress, setProgress] = useState<ProgressMessage | null>(null)
  const [reload, reset] = useState(0)
  const main = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const homeTitle = useRef<HTMLHeadingElement>(null)
  const prevPage = useRef<Page>('library')
  const ticket = useRef(0)
  const alive = useRef(true)
  const refreshAfterWrite = useRef(false)
  useLayoutEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  useLayoutEffect(() => {
    scrollTop()
    main.current?.scrollTo(0, 0)
    if (page !== 'library') title.current?.focus()
    else if (prevPage.current !== 'library') homeTitle.current?.focus()
    prevPage.current = page
  }, [page])
  useLayoutEffect(() => {
    if (error) {
      scrollTop()
      main.current?.scrollTo(0, 0)
    }
  }, [error])
  function show(s: Snapshot) {
    setData(s)
    const missing =
      view.folderId !== null &&
      (!s.world.folders.length || (view.folderId && !s.world.folders.some((f) => f.id === view.folderId)))
    if (!s.world.entries.length) changeView({ ...clearFilters, folderId: missing ? null : view.folderId })
    else if (missing) changeView({ folderId: null })
    indicate(s.suggestion)
  }
  useEffect(() => {
    if (!chat) return
    if (busy) {
      refreshAfterWrite.current = true
      return
    }
    const version = ++ticket.current
    send(chat, { type: 'load' })
      .then((r) => {
        if (!alive.current || version !== ticket.current || !('snapshot' in r)) return
        if (data && data.world.revision !== r.snapshot.world.revision && page !== 'library') {
          setError('This world has changed. Reload it before trying again.')
        } else show(r.snapshot)
      })
      .catch((e) => {
        if (alive.current && version === ticket.current) setError(e.message)
      })
  }, [sequence, reload])

  function changeView(patch: Partial<LibraryView>) {
    setView((previous) => ({ ...previous, ...patch }))
    setFocusTarget(null)
  }

  function open(next: Page, entry?: Entry) {
    setPage(next)
    edit(entry)
    setInitialDraft(undefined)
    setFocusTarget(null)
    if (next !== 'generator') setSeed(undefined)
    setError('')
    setNotice(undefined)
  }

  function weave(entry: Entry) {
    setSeed(entry)
    setPage('generator')
    setError('')
    setNotice(undefined)
  }

  function duplicate(entry: Entry) {
    setInitialDraft({
      category: entry.category,
      folderId: entry.folderId,
      title: `${entry.title} (copy)`.slice(0, 120),
      text: entry.text,
      keywords: [...entry.keywords],
      era: entry.era,
      enabled: entry.enabled,
      pinned: false,
      inGeneration: entry.inGeneration,
    })
    edit(undefined)
    setPage('editor')
    setError('')
    setNotice(undefined)
  }

  async function run(action: Action) {
    if (busy || !chat || !data) return
    ticket.current++
    setPending(action.type)
    setError('')
    setNotice(undefined)
    try {
      setProgress(null)
      const result = await send(
        chat,
        { ...action, revision: data.world.revision },
        action.type === 'generate'
          ? (p) => {
              if (alive.current) setProgress(p)
            }
          : undefined,
      )
      if (!alive.current || !('snapshot' in result)) return
      const next = result.snapshot
      show(next)
      // Keep the current view unless the new title or settings would hide the result.
      if (action.type === 'reroll' || (action.type === 'save' && page === 'editor')) {
        const entry = action.id ? next.world.entries.find((e) => e.id === action.id) : next.world.entries[0]
        if (entry) {
          setView((current) => {
            const category = current.category === 'all' ? 'all' : entry.category
            const folderId = current.folderId === null ? null : (entry.folderId ?? '')
            const visible = matchesFilters(next, { ...current, folderId })(entry)
            return { ...current, ...(!visible && clearFilters), category, folderId }
          })
        }
      }
      if (action.type === 'generate' || action.type === 'import') {
        const count = next.world.entries.length - data.world.entries.length
        open('library')
        changeView({
          ...clearFilters,
          folderId: action.type === 'generate' ? (action.brief.folderId ?? null) : null,
        })
        const partial = 'partial' in result ? result.partial : undefined
        setNotice({
          message: partial
            ? `Saved ${partial.completed} of ${partial.total} entries (${partial.reason === 'stopped' ? 'stopped early' : partial.reason}).`
            : count
              ? `${count} ${count === 1 ? 'entry' : 'entries'} added.`
              : 'Folders imported.',
          batch: action.type === 'generate' ? next.world.entries[0]?.batch : undefined,
        })
      } else if (action.type === 'reroll') {
        setFocusTarget((prev) => ({ id: action.id, seq: (prev?.seq ?? 0) + 1 }))
        setNotice({
          message: 'Entry rerolled.',
          restore: result.previous,
        })
      } else if (action.type === 'restore') {
        setNotice({ message: 'Previous entry restored.' })
      } else if (action.type === 'bulk') {
        if (action.patch.folderId !== undefined && view.folderId !== null)
          changeView({ folderId: action.patch.folderId ?? '' })
        setNotice({
          message: `Updated ${action.ids.length} ${action.ids.length === 1 ? 'entry' : 'entries'}.`,
        })
      } else if (page === 'folder') {
        open('library')
        if (action.type === 'saveFolder' && !action.id) changeView({ folderId: null })
      } else if (page === 'editor') {
        open('library')
      }
    } catch (e) {
      if (alive.current) setError((e as Error).message)
    } finally {
      if (alive.current) {
        setPending(undefined)
        setProgress(null)
        if (refreshAfterWrite.current) {
          refreshAfterWrite.current = false
          reset((v) => v + 1)
        }
      }
    }
  }

  function saveAuthor(patch: Partial<Author>) {
    if (!chat) return
    ticket.current++
    setData((prev) =>
      prev ? { ...prev, world: { ...prev.world, author: { ...prev.world.author, ...patch } } } : prev,
    )
    void send(chat, { type: 'saveAuthor', author: patch }).catch(() => {
      // Non-fatal: generation will still persist the author settings on submit.
    })
  }

  function saveWorldMeta(meta: { tone?: string; customPreset?: string; presetRules?: PresetRule[] }) {
    if (!chat) return
    ticket.current++
    setData((prev) =>
      prev
        ? {
            ...prev,
            world: {
              ...prev.world,
              ...(meta.tone !== undefined ? { tone: meta.tone } : {}),
              ...(meta.customPreset !== undefined ? { customPreset: meta.customPreset } : {}),
              ...(meta.presetRules !== undefined ? { presetRules: meta.presetRules } : {}),
            },
          }
        : prev,
    )
    void send(chat, { type: 'saveWorldMeta', ...meta }).catch(() => {
      // Non-fatal: generation will still persist world metadata on submit.
    })
  }

  async function exportBook(options: {
    mode: 'create' | 'append'
    name: string
    targetBookId?: string
    attachToCard?: boolean
    includeDisabled: boolean
  }): Promise<BookResult | undefined> {
    if (busy || !chat || !data) return undefined
    ticket.current++
    const action = { type: 'exportBook', ...options } as const
    setPending(action.type)
    setError('')
    try {
      const result = await send(chat, { ...action, revision: data.world.revision })
      if (!alive.current || !('book' in result)) return undefined
      if (result.refreshed) show(result.refreshed)
      return result.book
    } catch (e) {
      if (alive.current) setError((e as Error).message)
      return undefined
    } finally {
      if (alive.current) {
        setPending(undefined)
        setProgress(null)
        if (refreshAfterWrite.current) {
          refreshAfterWrite.current = false
          reset((v) => v + 1)
        }
      }
    }
  }

  const home = page === 'library'
  return (
    <main ref={main}>
      {home ? (
        <header class="hero">
          <div class="row">
            <h1 class="grow" tabIndex={-1} ref={homeTitle}>
              Worldbuilder
            </h1>
            <div class="hero-controls">
              <IconButton
                name={resolvedTheme === 'dark' ? 'sun' : 'moon'}
                title={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                click={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              />
              {data && (
                <IconButton
                  name="tune"
                  title="Prompt and settings"
                  disabled={busy}
                  click={() => open('settings')}
                />
              )}
            </div>
          </div>
          {data && (
            <span class="chat" title={data.name}>
              <Icon name="chat" size={14} />
              <span>{data.name}</span>
            </span>
          )}
        </header>
      ) : (
        <header class="bar row">
          <IconButton name="back" title="Back to world" disabled={busy} click={() => open('library')} />
          <h2 tabIndex={-1} ref={title}>
            {page === 'folder'
              ? folder
                ? 'Edit folder'
                : 'New folder'
              : page === 'editor'
                ? editing
                  ? 'Edit entry'
                  : initialDraft
                    ? 'Duplicate entry'
                    : 'Add entry'
                : page === 'settings'
                  ? 'Prompt & settings'
                  : 'Generate lore'}
          </h2>
        </header>
      )}
      <div class={`page ${home ? 'home' : ''}`}>
        {error && (
          <aside class="row warning" role="alert">
            <span class="grow">{error}</span>
            <button
              class="link"
              disabled={busy}
              onClick={() => {
                open('library')
                reset((n) => n + 1)
              }}
            >
              Reload
            </button>
            {data && <IconButton name="close" title="Dismiss error" click={() => setError('')} />}
          </aside>
        )}
        {data?.warning && <p class="warning">{data.warning}</p>}
        {pending === 'reroll' && chat && (
          <aside class="row notice" role="status">
            <Icon name="refresh" />
            <b class="grow">Rerolling entry…</b>
            <button type="button" class="link" onClick={() => cancel(chat)}>
              Stop
            </button>
          </aside>
        )}
        {notice && (
          <aside class="row notice" role="status">
            <Icon name="check" />
            <b class="grow">{notice.message}</b>
            {notice.batch && (
              <button class="link" onClick={() => run({ type: 'undo', batch: notice.batch! })}>
                Undo batch
              </button>
            )}
            {notice.restore && (
              <button class="link" onClick={() => run({ type: 'restore', entry: notice.restore! })}>
                Undo reroll
              </button>
            )}
            <IconButton name="close" title="Dismiss notice" click={() => setNotice(undefined)} />
          </aside>
        )}
        {!chat ? (
          <section class="empty">
            <Icon name="compass" size={38} />
            <h3>Open a chat to begin</h3>
            <p>Each conversation has its own history, characters and groups.</p>
          </section>
        ) : !data ? (
          !error && <p role="status">Opening your world…</p>
        ) : home ? (
          <Library
            {...{
              data,
              busy,
              run,
              open,
              weave,
              duplicate,
              editFolder: (target?: Folder) => {
                setFolder(target)
                open('folder')
              },
              view,
              changeView,
              focusTarget,
              focusEntry: (id: string) => setFocusTarget((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 })),
              clearFocus: () => setFocusTarget(null),
            }}
          />
        ) : page === 'folder' ? (
          <FolderEditor folder={folder} folders={data.world.folders} busy={busy} run={run} />
        ) : page === 'editor' ? (
          <Editor
            entry={editing}
            folders={data.world.folders}
            defaultFolder={view.folderId || undefined}
            initial={initialDraft}
            category={view.category === 'all' ? 'history' : view.category}
            busy={busy}
            save={(entry) => run({ type: 'save', entry, id: editing?.id })}
            remove={() => editing && run({ type: 'delete', id: editing.id })}
          />
        ) : page === 'settings' ? (
          <Settings {...{ data, run, exportBook, busy, theme, setTheme }} />
        ) : (
          <Generator
            {...{ data, seed, busy, progress, connections }}
            category={seed || view.category === 'all' ? undefined : view.category}
            defaultFolder={view.folderId || undefined}
            clearSeed={() => setSeed(undefined)}
            generate={(brief) => run({ type: 'generate', brief })}
            cancel={() => cancel(chat)}
            saveAuthor={saveAuthor}
            saveWorldMeta={saveWorldMeta}
            models={async (connection) => {
              const r = await send(chat, { type: 'models', connection })
              return 'models' in r ? r.models : []
            }}
          />
        )}
      </div>
    </main>
  )
}
