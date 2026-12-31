import { useEffect, useRef, useState } from 'preact/hooks'
import { Icon } from './icons'
import { IconButton, Toggle } from './common'
import { findBacklinks, findSegments } from '../links'
import { categories, names, type Action, type Category, type Entry, type Snapshot } from '../world'
import { estimateTokens } from '../tokens'

export type Filter = 'all' | Category
export type StatusFilter = 'all' | 'pinned' | 'scene' | 'inGen' | 'excluded' | 'disabled'
export type Page = 'library' | 'generator' | 'settings' | 'editor'

type Props = {
  data: Snapshot
  busy: boolean
  run: (action: Action) => void
  open: (page: Page, entry?: Entry) => void
  weave: (entry: Entry) => void
  duplicate: (entry: Entry) => void
  filter: Filter
  pick: (value: Filter) => void
  query: string
  search: (q: string) => void
  focusTarget: { id: string; seq: number } | null
  focusEntry: (id: string) => void
  clearFocus: () => void
}
const tips = {
  all: 'Start with a memory, a person or a community. Add your own detail or let the writing model suggest connected lore.',
  history: 'Record a turning point, a local tradition or a fact that shapes the world today.',
  characters: 'Introduce a person, a relationship or a secret someone is trying to keep.',
  groups: 'Describe a community, faction, guild or family and what holds it together.',
}
const statusFilters: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'scene', label: 'In scene' },
  { id: 'pinned', label: 'Pinned' },
  { id: 'inGen', label: 'In gen' },
  { id: 'excluded', label: 'Excluded from gen' },
  { id: 'disabled', label: 'Disabled' },
]

function Card({
  e,
  all,
  busy,
  run,
  open,
  weave,
  duplicate,
  focusSeq,
  jump,
  clearFocus,
}: Pick<Props, 'busy' | 'open' | 'run' | 'weave' | 'duplicate' | 'clearFocus'> & {
  e: Entry
  all: Entry[]
  focusSeq: number | null
  jump: (id: string) => void
}) {
  const [expanded, expand] = useState(focusSeq !== null)
  const cardRef = useRef<HTMLElement>(null)
  const readBtnRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (focusSeq !== null) {
      expand(true)
      const reduced =
        typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      cardRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' })
      readBtnRef.current?.focus({ preventScroll: true })
    }
  }, [focusSeq])

  const segments = expanded ? findSegments(e, all) : null
  const backlinks = expanded ? findBacklinks(e, all) : []

  return (
    <article
      ref={cardRef}
      class={`${e.category} ${e.enabled ? '' : 'muted'} ${focusSeq !== null ? 'focused' : ''}`}
    >
      <div class="row card-top">
        <span class="category grow">
          <Icon name={e.category} size={16} />
          {names[e.category]}
        </span>
        <IconButton name="edit" title={`Edit ${e.title}`} click={() => open('editor', e)} disabled={busy} />
        <span class="gen-icon">
          <IconButton
            name="context"
            active={e.inGeneration}
            title={
              e.inGeneration
                ? `Exclude ${e.title} from lore generation`
                : `Include ${e.title} in lore generation`
            }
            disabled={busy}
            click={() => run({ type: 'save', id: e.id, entry: { ...e, inGeneration: !e.inGeneration } })}
          />
        </span>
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
      <div class="read-wrap">
        <button
          ref={readBtnRef}
          class="read"
          type="button"
          aria-expanded={expanded}
          onClick={() => {
            const next = !expanded
            expand(next)
            if (!next && focusSeq !== null) clearFocus()
          }}
        >
          <span class="title">{e.title}</span>
          {!expanded && <span class="body clipped">{e.text}</span>}
          {!expanded && (!e.inGeneration || e.era) && (
            <span class="meta-line">
              {e.era && <span class="era-chip">{e.era}</span>}
              {!e.inGeneration && <span class="excluded-chip">Excluded from gen</span>}
            </span>
          )}
        </button>
        {expanded && (
          <div class="expanded-body">
            <p class="body">
              {segments?.map((seg) =>
                seg.targetId ? (
                  <button
                    type="button"
                    class="xref"
                    title={`Jump to ${seg.targetTitle}`}
                    onClick={() => jump(seg.targetId!)}
                  >
                    {seg.text}
                  </button>
                ) : (
                  seg.text
                ),
              )}
            </p>
            <div class="tags">
              {e.era && <span class="era-chip">{e.era}</span>}
              {e.keywords.map((word) => (
                <span>{word}</span>
              ))}
              {!e.inGeneration && <span class="excluded-chip">Excluded from gen</span>}
            </div>
            {backlinks.length > 0 && (
              <div class="backlinks">
                <span class="hint">Mentioned by</span>
                {backlinks.map((b) => (
                  <button type="button" class="link-chip" onClick={() => jump(b.id)}>
                    <Icon name="link" size={12} /> {b.title}
                  </button>
                ))}
              </div>
            )}
            <p class="hint">
              {e.origin === 'manual'
                ? 'Written by you'
                : e.origin === 'generated'
                  ? 'Generated lore'
                  : 'Imported lore'}{' '}
              · {!e.enabled ? 'Disabled' : e.pinned ? 'Always in prompt' : 'Matches by title or keyword'} ·{' '}
              {e.inGeneration ? 'Used in generation' : 'Excluded from generation'} ·{' '}
              {(e.tokens ?? estimateTokens(e.text)).toLocaleString()} tokens
            </p>
            <div class="card-actions">
              <button type="button" class="chip-btn" disabled={busy} onClick={() => weave(e)}>
                <Icon name="magic" size={14} /> Weave from this
              </button>
              <button
                type="button"
                class="chip-btn"
                disabled={busy}
                onClick={() => run({ type: 'reroll', id: e.id })}
              >
                <Icon name="refresh" size={14} /> Reroll
              </button>
              <button type="button" class="chip-btn" disabled={busy} onClick={() => duplicate(e)}>
                <Icon name="copy" size={14} /> Duplicate
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  )
}

export function Library({
  data,
  busy,
  run,
  open,
  weave,
  duplicate,
  filter,
  pick,
  query,
  search,
  focusTarget,
  focusEntry,
  clearFocus,
}: Props) {
  const [searching, show] = useState(!!query)
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (searching) searchRef.current?.focus()
  }, [searching])
  const [status, setStatus] = useState<StatusFilter>('all')
  const [timeline, setTimeline] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const { entries, prefs } = data.world
  const s = data.suggestion
  const sceneIds = new Set(data.preview.map((m) => m.id))

  const categoryCounts = {
    all: entries.length,
    history: entries.filter((e) => e.category === 'history').length,
    characters: entries.filter((e) => e.category === 'characters').length,
    groups: entries.filter((e) => e.category === 'groups').length,
  }

  const matching = entries.filter((e) => {
    if (filter !== 'all' && e.category !== filter) return false
    if (status === 'pinned' && !e.pinned) return false
    if (status === 'scene' && !sceneIds.has(e.id)) return false
    if (status === 'inGen' && !e.inGeneration) return false
    if (status === 'excluded' && e.inGeneration) return false
    if (status === 'disabled' && e.enabled) return false
    const q = query.toLowerCase().trim()
    if (!q) return true
    return [e.title, e.text, e.era, ...e.keywords].join(' ').toLowerCase().includes(q)
  })

  function jump(id: string) {
    pick('all')
    setStatus('all')
    search('')
    focusEntry(id)
  }

  const groups: Array<{ era: string; items: Entry[] }> = []
  if (timeline) {
    const map = new Map<string, Entry[]>()
    for (const e of matching) {
      const key = e.era.trim() || 'Untimed'
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(e)
    }
    for (const [era, items] of map) {
      if (era !== 'Untimed') groups.push({ era, items })
    }
    if (map.has('Untimed')) groups.push({ era: 'Untimed', items: map.get('Untimed')! })
  }

  const visibleIds = matching.map((e) => e.id)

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
        <div class="row head-tools">
          <IconButton
            name="timeline"
            title={timeline ? 'Switch to list view' : 'Group by era timeline'}
            active={timeline}
            click={() => setTimeline(!timeline)}
          />
          <IconButton
            name="bulk"
            title={bulkOpen ? 'Close bulk actions' : 'Bulk actions'}
            active={bulkOpen}
            disabled={!entries.length}
            click={() => setBulkOpen(!bulkOpen)}
          />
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
      </div>
      {searching && (
        <input
          aria-label="Search lore"
          type="search"
          placeholder="Search titles, lore, eras or keywords…"
          value={query}
          ref={searchRef}
          onInput={(e) => search(e.currentTarget.value)}
        />
      )}
      <nav aria-label="Filter by category">
        {(['all', ...categories] as const).map((c) => (
          <button class={c} aria-pressed={filter === c} onClick={() => pick(c)}>
            <span>{c === 'all' ? 'All' : names[c]}</span>
            {categoryCounts[c] > 0 && <span class="tab-count">{categoryCounts[c]}</span>}
          </button>
        ))}
      </nav>
      {entries.length > 0 && (
        <div class="status-pills" role="group" aria-label="Filter by status">
          {statusFilters.map((sf) => (
            <button
              type="button"
              class="pill"
              aria-pressed={status === sf.id}
              onClick={() => setStatus(sf.id)}
            >
              {sf.label}
            </button>
          ))}
        </div>
      )}
      {bulkOpen && matching.length > 0 && (
        <aside class="bulk-bar">
          <span class="hint">{matching.length} visible:</span>
          <button
            type="button"
            class="chip-btn"
            disabled={busy}
            onClick={() => run({ type: 'bulk', ids: visibleIds, patch: { enabled: true } })}
          >
            Enable all
          </button>
          <button
            type="button"
            class="chip-btn"
            disabled={busy}
            onClick={() => run({ type: 'bulk', ids: visibleIds, patch: { enabled: false } })}
          >
            Disable all
          </button>
          <button
            type="button"
            class="chip-btn"
            disabled={busy}
            onClick={() => run({ type: 'bulk', ids: visibleIds, patch: { inGeneration: true } })}
          >
            Include in gen
          </button>
          <button
            type="button"
            class="chip-btn"
            disabled={busy}
            onClick={() => run({ type: 'bulk', ids: visibleIds, patch: { inGeneration: false } })}
          >
            Exclude from gen
          </button>
        </aside>
      )}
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
      {timeline ? (
        <div class="stack">
          {groups.map((g) => (
            <section class="era-group" key={g.era}>
              <h3 class="era-heading">
                <Icon name="timeline" size={15} />
                <span>{g.era}</span>
                <span class="count">{g.items.length}</span>
              </h3>
              <div class="cards">
                {g.items.map((e) => (
                  <Card
                    key={e.id}
                    e={e}
                    all={entries}
                    run={run}
                    open={open}
                    weave={weave}
                    duplicate={duplicate}
                    busy={busy}
                    focusSeq={focusTarget?.id === e.id ? focusTarget.seq : null}
                    jump={jump}
                    clearFocus={clearFocus}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div class="cards">
          {matching.map((e) => (
            <Card
              key={e.id}
              e={e}
              all={entries}
              run={run}
              open={open}
              weave={weave}
              duplicate={duplicate}
              busy={busy}
              focusSeq={focusTarget?.id === e.id ? focusTarget.seq : null}
              jump={jump}
              clearFocus={clearFocus}
            />
          ))}
        </div>
      )}
      {!matching.length && (
        <section class="empty">
          <Icon name={filter === 'all' ? 'all' : filter} size={32} />
          <h3>
            {query || status !== 'all'
              ? 'No matching entries'
              : filter === 'all'
                ? 'Your first page is blank'
                : `No ${names[filter].toLowerCase()} yet`}
          </h3>
          <p>{query || status !== 'all' ? 'Try another keyword, status or category.' : tips[filter]}</p>
          {(query || status !== 'all') && (
            <button
              class="link"
              onClick={() => {
                search('')
                setStatus('all')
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
