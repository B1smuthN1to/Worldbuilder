import { useState } from 'preact/hooks'
import { Disclosure, Row, Stepper } from './common'
import { Icon, type IconName } from './icons'
import { PromptPreview } from './preview'
import {
  draft,
  readFolders,
  type Folder,
  type Action,
  type BookResult,
  type Draft,
  type Snapshot,
} from '../world'

export type ThemeMode = 'auto' | 'light' | 'dark'
const themes: Array<{ id: ThemeMode; label: string; icon: IconName }> = [
  { id: 'auto', label: 'Auto', icon: 'auto' },
  { id: 'light', label: 'Light', icon: 'sun' },
  { id: 'dark', label: 'Dark', icon: 'moon' },
]

function download(entries: Draft[], folders: Folder[]) {
  const json = JSON.stringify({ version: 1, folders, entries: entries.map(draft) }, null, 2)
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'worldbuilder.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function Settings({
  data,
  run,
  exportBook,
  busy,
  theme,
  setTheme,
}: {
  data: Snapshot
  run: (action: Action) => void
  exportBook: (options: {
    mode: 'create' | 'append'
    name: string
    targetBookId?: string
    attachToCard?: boolean
    includeDisabled: boolean
  }) => Promise<BookResult | undefined>
  busy: boolean
  theme: ThemeMode
  setTheme: (next: ThemeMode) => void
}) {
  const { prefs, entries, folders } = data.world
  const [fileError, setError] = useState('')
  const [pending, setPending] = useState<{ entries: Draft[]; folders: Folder[] }>()
  const hasAttached = data.attachedBooks.length > 0
  const [bookMode, setBookMode] = useState<'create' | 'append'>(hasAttached ? 'append' : 'create')
  const [targetBookId, setTargetBookId] = useState(data.attachedBooks[0]?.id ?? '')
  const [attachToCard, setAttachToCard] = useState(Boolean(data.characterName))
  const [bookName, setBookName] = useState(`Worldbuilder · ${data.name}`)
  const [includeDisabled, setIncludeDisabled] = useState(false)
  const [bookResult, setBookResult] = useState<BookResult>()
  const effectiveBookMode: 'create' | 'append' = bookMode === 'append' && hasAttached ? 'append' : 'create'
  const effectiveTargetId = data.attachedBooks.some((b) => b.id === targetBookId)
    ? targetBookId
    : (data.attachedBooks[0]?.id ?? '')

  const update = (change: Partial<typeof prefs>) =>
    run({ type: 'preferences', prefs: { ...prefs, ...change } })
  async function load(file?: File) {
    if (!file) return
    setPending(undefined)
    setError('')
    try {
      const json = JSON.parse(await file.text())
      if (json?.version !== 1 || !Array.isArray(json.entries)) throw new Error()
      const folders = readFolders(json.folders)
      if (!json.entries.length && !folders.length) throw new Error()
      setPending({ entries: json.entries.map(draft), folders })
    } catch {
      setError('Select a valid Worldbuilder JSON export with at least one entry or folder.')
    }
  }
  const exportableCount = includeDisabled ? entries.length : entries.filter((e) => e.enabled).length

  return (
    <fieldset class="stack" disabled={busy}>
      <section class="box stack">
        <Row
          title="Inject lore into the prompt"
          checked={prefs.inject}
          change={(inject) => update({ inject })}
          description={
            prefs.inject ? 'Only this chat. Disabled entries never appear.' : 'Prompt injection is paused.'
          }
        />
        {prefs.inject && (
          <>
            <Stepper
              label="Recent turns to match"
              value={prefs.lookback}
              max={12}
              set={(lookback) => update({ lookback })}
            />
            <Stepper
              label="Scene match limit"
              value={prefs.matches}
              max={20}
              set={(matches) => update({ matches })}
            />
            <p class="hint">
              Pinned entries are extra. Names and keyword phrases match whole words, with more recent matches
              first.
            </p>
          </>
        )}
      </section>
      {prefs.inject && <PromptPreview data={data} />}
      <section class="box">
        <Row
          title="Offer story prompts"
          checked={prefs.suggest}
          change={(suggest) => update({ suggest })}
          description="Suggest openings and time skips. Never generate automatically."
        />
      </section>
      <section class="box stack">
        <h3>Appearance</h3>
        <div class="options inline" role="group" aria-label="Color theme">
          {themes.map((t) => (
            <button type="button" aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>
              <Icon name={t.icon} />
              {t.label}
            </button>
          ))}
        </div>
        <p class="hint">
          Applies to Worldbuilder across all chats. Auto follows your Lumiverse or system theme.
        </p>
      </section>
      {entries.length > 0 && (
        <Disclosure
          icon="book"
          title="Export to Lumiverse World Book"
          note={
            hasAttached
              ? 'Add to an attached book or create a new one.'
              : 'Create a book from this chat’s lore.'
          }
        >
          {hasAttached && (
            <div class="options grid-2" role="group" aria-label="World Book destination">
              <button
                type="button"
                aria-pressed={effectiveBookMode === 'append'}
                onClick={() => {
                  setBookMode('append')
                  setBookResult(undefined)
                }}
              >
                <Icon name="link" />
                Add to card’s book
              </button>
              <button
                type="button"
                aria-pressed={effectiveBookMode === 'create'}
                onClick={() => {
                  setBookMode('create')
                  setBookResult(undefined)
                }}
              >
                <Icon name="add" />
                Create new book
              </button>
            </div>
          )}
          {effectiveBookMode === 'append' ? (
            <div>
              <label>
                Attached World Book
                <select
                  value={effectiveTargetId}
                  onChange={(e) => {
                    setTargetBookId(e.currentTarget.value)
                    setBookResult(undefined)
                  }}
                >
                  {data.attachedBooks.map((book) => (
                    <option value={book.id}>{book.name}</option>
                  ))}
                </select>
              </label>
              <p class="hint">Entries already in that World Book are skipped to avoid duplicates.</p>
            </div>
          ) : (
            <>
              {data.booksWarning ? (
                <p class="warning" role="alert">
                  {data.booksWarning}
                </p>
              ) : !hasAttached && data.characterName ? (
                <p class="hint">No World Books are attached to {data.characterName} yet.</p>
              ) : !data.characterName ? (
                <p class="hint">
                  No character card is linked to this chat, so World Books will be created standalone.
                </p>
              ) : null}
              <label>
                New World Book name
                <input
                  value={bookName}
                  maxLength={120}
                  onInput={(e) => {
                    setBookName(e.currentTarget.value)
                    setBookResult(undefined)
                  }}
                  placeholder="Worldbuilder · My World"
                />
              </label>
              {data.characterName && (
                <Row
                  title={`Attach to ${data.characterName}`}
                  description="Link the new World Book directly to this character card"
                  checked={attachToCard}
                  change={(v) => {
                    setAttachToCard(v)
                    setBookResult(undefined)
                  }}
                />
              )}
            </>
          )}
          {entries.some((entry) => !entry.enabled) && (
            <Row
              title="Include disabled entries"
              description="Export disabled records as disabled World Book entries"
              checked={includeDisabled}
              change={(v) => {
                setIncludeDisabled(v)
                setBookResult(undefined)
              }}
            />
          )}
          <button
            type="button"
            class="secondary full"
            disabled={!exportableCount || (effectiveBookMode === 'append' && !effectiveTargetId)}
            onClick={async () => {
              setBookResult(undefined)
              const res = await exportBook({
                mode: effectiveBookMode,
                name: bookName,
                targetBookId: effectiveBookMode === 'append' ? effectiveTargetId : undefined,
                attachToCard: effectiveBookMode === 'create' ? attachToCard : undefined,
                includeDisabled,
              })
              if (res) {
                setBookResult(res)
                if (res.mode === 'create' && res.attached) setTargetBookId(res.id)
              }
            }}
          >
            <Icon name="book" />{' '}
            {effectiveBookMode === 'append'
              ? `Add ${exportableCount} ${exportableCount === 1 ? 'entry' : 'entries'} to World Book`
              : `Create World Book (${exportableCount} ${exportableCount === 1 ? 'entry' : 'entries'})`}
          </button>
          {bookResult && (
            <>
              <p class="notice" role="status">
                {bookResult.mode === 'append'
                  ? `Added ${bookResult.count} ${bookResult.count === 1 ? 'entry' : 'entries'} to “${bookResult.name}”${bookResult.skipped ? ` (${bookResult.skipped} duplicate${bookResult.skipped === 1 ? '' : 's'} skipped)` : ''}.`
                  : `Created “${bookResult.name}” with ${bookResult.count} ${bookResult.count === 1 ? 'entry' : 'entries'}${bookResult.attached && data.characterName ? ` and attached it to ${data.characterName}` : ''}.`}
              </p>
              {bookResult.attachWarning && (
                <p class="warning" role="alert">
                  {bookResult.attachWarning}
                </p>
              )}
            </>
          )}
        </Disclosure>
      )}
      <section class="box stack">
        <h3>JSON backup</h3>
        <p class="hint">
          JSON includes folders, entries, keywords, eras and switches, not chat turns or connection details.
        </p>
        <div class="row actions">
          {(entries.length > 0 || folders.length > 0) && (
            <button class="secondary" onClick={() => download(entries, folders)}>
              <Icon name="download" />
              Export
            </button>
          )}
          <button
            class="secondary"
            onClick={(e) => e.currentTarget.parentElement?.querySelector('input')?.click()}
          >
            <Icon name="upload" />
            Import
          </button>
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              void load(e.currentTarget.files?.[0])
              e.currentTarget.value = ''
            }}
          />
        </div>
        {fileError && (
          <p role="alert" class="warning">
            {fileError}
          </p>
        )}
        {pending && (
          <>
            <p>
              Merge {pending.entries.length} {pending.entries.length === 1 ? 'entry' : 'entries'}
              {pending.folders.length > 0 &&
                ` and ${pending.folders.length} ${pending.folders.length === 1 ? 'folder' : 'folders'}`}
              ? Existing titles in the same category are kept.{' '}
              {pending.folders.length > 0 && 'Folders with matching names keep their current colors. '}Enabled
              and pinned lore can enter future prompts.
            </p>
            <div class="row">
              <button class="secondary" onClick={() => setPending(undefined)}>
                Cancel
              </button>
              <button class="primary" onClick={() => run({ type: 'import', ...pending })}>
                {pending.entries.length ? 'Merge entries' : 'Merge folders'}
              </button>
            </div>
          </>
        )}
      </section>
    </fieldset>
  )
}
