import { useState } from 'preact/hooks'
import { Icon } from './icons'
import { IconButton, Toggle } from './common'
import { categories, names, type Action, type Category, type Entry, type Snapshot } from '../world'

export type Filter = 'all' | Category
export type Page = 'library' | 'generator' | 'settings' | 'editor'
type Props = {
  data: Snapshot
  busy: boolean
  run: (action: Action) => void
  open: (page: Page, entry?: Entry) => void
  filter: Filter
  pick: (value: Filter) => void
  query: string
  search: (q: string) => void
}
const tips = {
  all: 'Start with a memory, a person or a community. Add your own detail or let the writing model suggest connected lore.',
  history: 'Record a turning point, a local tradition or a fact that shapes the world today.',
  characters: 'Introduce a person, a relationship or a secret someone is trying to keep.',
  groups: 'Describe a community, faction, guild or family and what holds it together.',
}
function Card({ e, busy, run, open }: Pick<Props, 'busy' | 'open' | 'run'> & { e: Entry }) {
  const [expanded, expand] = useState(false)
  return (
    <article class={`${e.category} ${e.enabled ? '' : 'muted'}`}>
      <div class="row card-top">
        <span class="category grow">
          <Icon name={e.category} size={16} />
          {names[e.category]}
        </span>
        <IconButton name="edit" title={`Edit ${e.title}`} click={() => open('editor', e)} disabled={busy} />
        <IconButton
          name="pin"
          active={e.pinned}
          title={`${e.pinned ? 'Unpin' : 'Pin'} ${e.title}`}
          disabled={busy}
          click={() => run({ type: 'save', id: e.id, entry: { ...e, pinned: !e.pinned } })}
        />
        <Toggle
          label={`Enable ${e.title}`}
          checked={e.enabled}
          disabled={busy}
          change={(enabled) => run({ type: 'save', id: e.id, entry: { ...e, enabled } })}
        />
      </div>
      <button class="read" type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
        <span class="title">{e.title}</span>
        <span class={`body ${expanded ? '' : 'clipped'}`}>{e.text}</span>
        {expanded && (
          <>
            <span class="tags">
              {e.keywords.map((word) => (
                <span>{word}</span>
              ))}
            </span>
            <span class="hint">
              {e.origin === 'manual'
                ? 'Written by you'
                : e.origin === 'generated'
                  ? 'Generated lore'
                  : 'Imported lore'}{' '}
              · {!e.enabled ? 'Disabled' : e.pinned ? 'Always in prompt' : 'Matches by title or keyword'}
            </span>
          </>
        )}
      </button>
    </article>
  )
}
export function Library({ data, busy, run, open, filter, pick, query, search }: Props) {
  const [searching, show] = useState(!!query)
  const { entries, prefs } = data.world
  const s = data.suggestion
  const matching = entries.filter(
    (e) =>
      (filter === 'all' || e.category === filter) &&
      [e.title, e.text, ...e.keywords].join(' ').toLowerCase().includes(query.toLowerCase().trim()),
  )
  return (
    <>
      <div class="actions row">
        <button class="primary" disabled={busy} onClick={() => open('generator')}>
          <Icon name="magic" />
          Generate lore
        </button>
        <button class="secondary" disabled={busy} onClick={() => open('editor')}>
          <Icon name="add" />
          Add entry
        </button>
      </div>
      {s && (
        <aside class="suggestion row">
          <button class="row grow" disabled={busy} onClick={() => open('generator')}>
            <Icon name={s.kind} size={23} />
            <span class="grow">
              <b>{s.kind === 'skip' ? 'A shift in time?' : 'Begin a living history'}</b>
              <span>
                {s.kind === 'skip'
                  ? `“${s.elapsed}” · Explore what changed.`
                  : 'Build a past for this opening scene.'}
              </span>
            </span>
          </button>
          <IconButton
            name="close"
            title="Dismiss suggestion"
            disabled={busy}
            click={() => run({ type: 'dismiss', key: s.key })}
          />
        </aside>
      )}
      <div class="row library-head">
        <h2 class="grow">
          World entries <span class="count">{entries.length}</span>
        </h2>
        <IconButton
          name="search"
          title={searching ? 'Close search' : 'Search entries'}
          active={searching}
          click={() => {
            search('')
            show(!searching)
          }}
        />
      </div>
      {searching && (
        <input
          aria-label="Search lore"
          type="search"
          placeholder="Search titles, lore or keywords…"
          value={query}
          ref={(el) => {
            if (el && !el.value) el.focus()
          }}
          onInput={(e) => search(e.currentTarget.value)}
        />
      )}
      <nav aria-label="Filter by category">
        {(['all', ...categories] as const).map((c) => (
          <button class={c} aria-pressed={filter === c} onClick={() => pick(c)}>
            {c === 'all' ? 'All' : names[c]}
          </button>
        ))}
      </nav>
      <button class="prompt row" onClick={() => open('settings')} disabled={busy}>
        <span class={prefs.inject ? 'dot on' : 'dot'} />
        <span class="grow">
          {prefs.inject
            ? `Prompt on · ${data.preview.length} ${data.preview.length === 1 ? 'entry' : 'entries'} in this scene`
            : 'Prompt paused'}
        </span>
        <Icon name="eye" size={16} />
        Preview
      </button>
      <div class="cards">
        {matching.map((e) => (
          <Card key={e.id} e={e} run={run} open={open} busy={busy} />
        ))}
      </div>
      {!matching.length && (
        <section class="empty">
          <Icon name={filter === 'all' ? 'all' : filter} size={32} />
          <h3>
            {query
              ? 'No matching entries'
              : filter === 'all'
                ? 'Your first page is blank'
                : `No ${names[filter].toLowerCase()} yet`}
          </h3>
          <p>{query ? 'Try another keyword or category.' : tips[filter]}</p>
          {query && (
            <button
              class="link"
              onClick={() => {
                search('')
                pick('all')
              }}
            >
              Clear filters
            </button>
          )}
        </section>
      )}
    </>
  )
}
