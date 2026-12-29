import { useState } from 'preact/hooks'
import { Row, Stepper } from './common'
import { Icon, type IconName } from './icons'
import { formatLore } from '../recall'
import { draft, type Action, type BookResult, type Draft, type Snapshot } from '../world'

export type ThemeMode = 'auto' | 'light' | 'dark'
const themes: Array<{ id: ThemeMode; label: string; icon: IconName }> = [
  { id: 'auto', label: 'Auto', icon: 'auto' },
  { id: 'light', label: 'Light', icon: 'sun' },
  { id: 'dark', label: 'Dark', icon: 'moon' },
]

function download(entries: Draft[]) {
  const json = JSON.stringify({ version: 1, entries: entries.map(draft) }, null, 2)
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
  exportBook: (name: string, includeDisabled: boolean) => Promise<BookResult | undefined>
  busy: boolean
  theme: ThemeMode
  setTheme: (next: ThemeMode) => void
}) {
  const { prefs, entries } = data.world
  const [fileError, setError] = useState('')
  const [pending, setPending] = useState<Draft[]>()
  const [bookName, setBookName] = useState(`Worldbuilder · ${data.name}`)
  const [includeDisabled, setIncludeDisabled] = useState(false)
  const [bookResult, setBookResult] = useState<BookResult>()
  const update = (change: Partial<typeof prefs>) =>
    run({ type: 'preferences', prefs: { ...prefs, ...change } })
  async function load(file?: File) {
    if (!file) return
    setPending(undefined)
    setError('')
    try {
      const json = JSON.parse(await file.text())
      if (json?.version !== 1 || !Array.isArray(json.entries) || !json.entries.length) throw new Error()
      setPending(json.entries.map(draft))
    } catch {
      setError('Select a valid Worldbuilder JSON export with at least one entry.')
    }
  }
  const exportableCount = includeDisabled ? entries.length : entries.filter((e) => e.enabled).length

  return (
    <fieldset class="stack" disabled={busy}>
      <section class="box stack">
        <h3>Appearance</h3>
        <div class="options" role="group" aria-label="Color theme">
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
      <section class="box stack">
        <Row
          title="Inject lore into the prompt"
          checked={prefs.inject}
          change={(inject) => update({ inject })}
          description="Only this chat. Disabled entries never appear."
        />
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
      </section>
      <section class="box stack">
        <h3>Prompt preview</h3>
        {data.preview.length ? (
          <>
            {data.preview.map((m) => (
              <div class="row match">
                <b class="grow">{entries.find((e) => e.id === m.id)?.title}</b>
                <span>{m.reason}</span>
              </div>
            ))}
            <details>
              <summary>Read the inserted text</summary>
              <p class="prose">{formatLore(entries, data.preview)}</p>
            </details>
          </>
        ) : (
          <p>
            {prefs.inject
              ? 'No matches yet. Pin an entry or mention its title or keywords in chat.'
              : 'Prompt injection is paused.'}
          </p>
        )}
        <p class="hint">
          Based on visible turns. Check Lumiverse’s Prompt Breakdown for the actual assembled request.
        </p>
      </section>
      <section class="box">
        <Row
          title="Offer story prompts"
          checked={prefs.suggest}
          change={(suggest) => update({ suggest })}
          description="Suggest openings and time skips. Never generate automatically."
        />
      </section>
      <section class="box stack">
        <h3>Export to Lumiverse World Book</h3>
        <p class="hint">
          Create a reusable native World Book from this chat’s lore so you can attach it to characters or
          other chats.
        </p>
        <label>
          World Book name
          <input
            value={bookName}
            maxLength={120}
            onInput={(e) => setBookName(e.currentTarget.value)}
            placeholder="Worldbuilder · My World"
          />
        </label>
        <Row
          title="Include disabled entries"
          description="Export disabled records as disabled World Book entries"
          checked={includeDisabled}
          change={setIncludeDisabled}
        />
        <button
          type="button"
          class="secondary full"
          disabled={!exportableCount}
          onClick={async () => {
            setBookResult(undefined)
            const res = await exportBook(bookName, includeDisabled)
            if (res) setBookResult(res)
          }}
        >
          <Icon name="book" /> Save {exportableCount} {exportableCount === 1 ? 'entry' : 'entries'} as World
          Book
        </button>
        {bookResult && (
          <p class="notice" role="status">
            Saved “{bookResult.name}” with {bookResult.count} {bookResult.count === 1 ? 'entry' : 'entries'}{' '}
            in Lumiverse World Books.
          </p>
        )}
      </section>
      <section class="box stack">
        <h3>Move or back up lore (JSON)</h3>
        <p class="hint">
          JSON includes entries, keywords, eras and their switches, not chat turns or connection details.
        </p>
        <div class="row actions">
          <button class="secondary" disabled={!entries.length} onClick={() => download(entries)}>
            <Icon name="download" />
            Export
          </button>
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
              Merge {pending.length} entries? Existing titles in the same category are kept. Enabled and
              pinned lore can enter future prompts.
            </p>
            <div class="row">
              <button class="secondary" onClick={() => setPending(undefined)}>
                Cancel
              </button>
              <button class="primary" onClick={() => run({ type: 'import', entries: pending })}>
                Merge entries
              </button>
            </div>
          </>
        )}
      </section>
    </fieldset>
  )
}
