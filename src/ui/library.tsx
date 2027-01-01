import { useEffect, useRef, useState } from 'preact/hooks'
import { FolderIcon, FolderSelect, FolderShelf } from './folders'
import { Icon } from './icons'
import { PromptPreview } from './preview'
import { IconButton, Toggle } from './common'
import { findBacklinks, findSegments } from '../links'
import {
  categories,
  names,
  type Action,
  type Category,
  type Entry,
  type Folder,
  type Snapshot,
} from '../world'
import { estimateTokens } from '../tokens'

type StatusFilter = 'all' | 'pinned' | 'scene' | 'inGen' | 'excluded' | 'disabled'
export type Page = 'library' | 'generator' | 'settings' | 'editor' | 'folder'

export type LibraryView = {
  category: 'all' | Category
  status: StatusFilter
  query: string
  folderId: string | null // null: all folders; empty string: unfiled
  timeline: boolean
}
export const clearFilters = { category: 'all', status: 'all', query: '', folderId: null } as const

type Props = {
  data: Snapshot
  busy: boolean
  run: (action: Action) => void
  open: (page: Page, entry?: Entry) => void
  weave: (entry: Entry) => void
  duplicate: (entry: Entry) => void
  editFolder: (folder?: Folder) => void
  view: LibraryView
  changeView: (patch: Partial<LibraryView>) => void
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
  { id: 'all', label: 'Any status' },
  { id: 'scene', label: 'In scene' },
  { id: 'pinned', label: 'Pinned' },
  { id: 'inGen', label: 'In generation' },
  { id: 'excluded', label: 'Not in generation' },
  { id: 'disabled', label: 'Disabled' },
]

// Category totals reflect the other filters, not just the selected category.
export function matchesFilters(data: Snapshot, view: LibraryView) {
  const { status } = view
  const q = view.query.trim().toLowerCase()
  const sceneIds = new Set(data.preview.map((m) => m.id))
  return (e: Entry) => {
    if (view.folderId !== null && (e.folderId ?? '') !== view.folderId) return false
    if (status === 'pinned' && !e.pinned) return false
    if (status === 'scene' && !sceneIds.has(e.id)) return false
    if (status === 'inGen' && !e.inGeneration) return false
    if (status === 'excluded' && e.inGeneration) return false
    if (status === 'disabled' && e.enabled) return false
    return !q || [e.title, e.text, e.era, ...e.keywords].join(' ').toLowerCase().includes(q)
  }
}

function Card({
  e,
  folder,
  all,
  timeline,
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
  folder?: Folder
  all: Entry[]
  timeline: boolean
  focusSeq: number | null
  jump: (id: string) => void
}) {
  const [showDetails, expand] = useState(false)
  const expanded = showDetails || focusSeq !== null
  const cardRef = useRef<HTMLElement>(null)
  const readBtnRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (focusSeq !== null) {
      const reduced =
        typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      cardRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' })
      readBtnRef.current?.focus({ preventScroll: true })
    }
  }, [focusSeq])

  const era = !timeline && e.era
  const folderTag = folder && (
    <span class="folder-tag">
      <FolderIcon color={folder.color} />
      {folder.name}
    </span>
  )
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
          label={`Enable ${e.title} in the chat prompt`}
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
          aria-label={e.title}
          aria-expanded={expanded}
          onClick={() => {
            const next = !expanded
            expand(next)
            if (!next && focusSeq !== null) clearFocus()
          }}
        >
          <span class="row card-title">
            <span class="title grow">{e.title}</span>
            <Icon name="right" size={16} />
          </span>
          {!expanded && <span class="body clipped">{e.text}</span>}
          {!expanded && (!e.inGeneration || era || folder) && (
            <span class="meta-line">
              {folderTag}
              {era && <span class="era-chip">{era}</span>}
              {!e.inGeneration && <span class="excluded-chip">Not in generation</span>}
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
            {(folder || era || e.keywords.length > 0) && (
              <div class="tags">
                {folderTag}
                {era && <span class="era-chip">{era}</span>}
                {e.keywords.map((word) => (
                  <span key={word}>{word}</span>
                ))}
              </div>
            )}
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
  editFolder,
  view,
  changeView,
  focusTarget,
  focusEntry,
  clearFocus,
}: Props) {
  const { category, status, query, folderId } = view
  const [previewOpen, setPreviewOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [destination, setDestination] = useState<string>()
  const { entries, prefs, folders } = data.world
  const byId = new Map(folders.map((f) => [f.id, f]))
  const s = data.suggestion
  const canGroup = entries.some((e) => e.era)
  const timeline = view.timeline && canGroup
  const q = query.trim()
  const filtered = folderId !== null || !!q || status !== 'all' || category !== 'all'
  const candidates = entries.filter(matchesFilters(data, view))
  const counts = { history: 0, characters: 0, groups: 0 }
  for (const e of candidates) counts[e.category]++
  const matching = category === 'all' ? candidates : candidates.filter((e) => e.category === category)

  function jump(id: string) {
    if (!matching.some((e) => e.id === id)) changeView(clearFilters)
    setPreviewOpen(false)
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

  function cards(items: Entry[]) {
    return (
      <div class="cards">
        {items.map((e) => (
          <Card
            key={e.id}
            e={e}
            all={entries}
            folder={folderId === null && e.folderId ? byId.get(e.folderId) : undefined}
            {...{ timeline, run, open, weave, duplicate, busy, jump, clearFocus }}
            focusSeq={focusTarget?.id === e.id ? focusTarget.seq : null}
          />
        ))}
      </div>
    )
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
          <Icon name={s.kind} size={17} />
          <span class="grow">
            {s.kind === 'skip' ? (
              <>
                <b>Time skip</b> · {s.elapsed}
              </>
            ) : (
              'Build a past for this opening scene.'
            )}
          </span>
          <IconButton
            name="close"
            title="Dismiss suggestion"
            disabled={busy}
            click={() => run({ type: 'dismiss', key: s.key })}
          />
        </aside>
      )}
      {entries.length > 0 && (
        <>
          <button
            type="button"
            class="prompt row"
            aria-expanded={prefs.inject ? previewOpen : undefined}
            aria-controls={previewOpen && prefs.inject ? 'prompt-preview' : undefined}
            onClick={() => (prefs.inject ? setPreviewOpen(!previewOpen) : open('settings'))}
            disabled={busy}
          >
            <span class={prefs.inject ? 'dot on' : 'dot'} />
            <span class="grow">
              {prefs.inject ? `Prompt on · ${data.preview.length} in scene` : 'Prompt paused'}
            </span>
            <Icon name={prefs.inject ? 'eye' : 'tune'} size={16} />
            {prefs.inject ? (previewOpen ? 'Hide preview' : 'Preview') : 'Settings'}
          </button>
          {previewOpen && prefs.inject && <PromptPreview data={data} jump={jump} />}
        </>
      )}
      <div class="row library-head">
        <h2 class="grow">
          {filtered ? 'Results' : 'World entries'}{' '}
          <span class="count" aria-live="polite">
            {filtered ? `${matching.length} of ${entries.length}` : entries.length}
          </span>
        </h2>
        <div class="row head-tools">
          {filtered && (
            <button
              type="button"
              class="link"
              aria-label="Clear filters"
              onClick={() => changeView(clearFilters)}
            >
              Clear
            </button>
          )}
          <IconButton name="newFolder" title="New folder" disabled={busy} click={() => editFolder()} />
          {canGroup && (
            <IconButton
              name="timeline"
              title={timeline ? 'Switch to list view' : 'Group by era timeline'}
              active={timeline}
              click={() => changeView({ timeline: !timeline })}
            />
          )}
          {entries.length > 0 && (
            <IconButton
              name="bulk"
              title={bulkOpen ? 'Close bulk actions' : 'Bulk actions'}
              active={bulkOpen}
              disabled={!matching.length && !bulkOpen}
              click={() => setBulkOpen(!bulkOpen)}
            />
          )}
        </div>
      </div>
      {folders.length > 0 && (
        <FolderShelf
          folders={folders}
          entries={entries}
          folderId={folderId}
          busy={busy}
          editFolder={editFolder}
          select={(folderId) => changeView({ folderId })}
        />
      )}
      {entries.length > 0 && (
        <>
          <div class="row filters">
            <div class="search grow">
              <Icon name="search" size={16} />
              <input
                aria-label="Search lore"
                type="search"
                placeholder="Search"
                title="Search titles, lore, eras or keywords"
                value={query}
                onInput={(e) => changeView({ query: e.currentTarget.value })}
              />
            </div>
            <select
              aria-label="Filter by status"
              class={status === 'all' ? '' : 'active'}
              value={status}
              onChange={(e) => changeView({ status: e.currentTarget.value as StatusFilter })}
            >
              {statusFilters.map((sf) => (
                <option value={sf.id} key={sf.id}>
                  {sf.label}
                </option>
              ))}
            </select>
          </div>
          <nav aria-label="Filter by category">
            {(['all', ...categories] as const).map((c) => (
              <button
                key={c}
                class={c}
                aria-pressed={category === c}
                onClick={() => changeView({ category: c })}
              >
                <span>{c === 'all' ? 'All' : names[c]}</span>
                {c !== 'all' && <span class="tab-count">{counts[c]}</span>}
              </button>
            ))}
          </nav>
        </>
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
          {folders.length > 0 && (
            <div class="row bulk-move">
              <FolderSelect
                label="Move visible entries to"
                folders={folders}
                value={destination}
                change={setDestination}
              />
              <button
                type="button"
                class="secondary"
                disabled={busy || matching.every((e) => e.folderId === destination)}
                onClick={() =>
                  run({ type: 'bulk', ids: visibleIds, patch: { folderId: destination ?? null } })
                }
              >
                Move {matching.length}
              </button>
            </div>
          )}
        </aside>
      )}
      {timeline ? (
        <div class="stack">
          {groups.map((g) => (
            <section class="era-group" key={g.era}>
              <h3 class="era-heading">
                <Icon name="timeline" size={15} />
                <span>{g.era}</span>
                <span class="count">{g.items.length}</span>
              </h3>
              {cards(g.items)}
            </section>
          ))}
        </div>
      ) : (
        cards(matching)
      )}
      {!matching.length && (
        <section class="empty">
          <Icon name={category} size={32} />
          <h3>
            {q || status !== 'all'
              ? 'No matching entries'
              : folderId !== null && category === 'all'
                ? folderId
                  ? 'This folder is empty'
                  : 'No unfiled entries'
                : category === 'all'
                  ? 'Your first page is blank'
                  : `No ${names[category].toLowerCase()} yet`}
          </h3>
          <p>
            {status === 'scene' && !prefs.inject
              ? 'Resume prompt injection in settings to see matches in this scene.'
              : q || status !== 'all'
                ? 'Try another keyword, status or category.'
                : folderId && category === 'all'
                  ? 'Add an entry here, or choose All folders and move entries with Bulk actions.'
                  : tips[category]}
          </p>
        </section>
      )}
    </>
  )
}
