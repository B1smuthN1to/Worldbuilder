import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { folderKey, folderNameLimit, type Action, type Entry, type Folder } from '../world'
import { IconButton } from './common'
import { Icon } from './icons'

const colors = {
  Amber: '#d39638',
  Coral: '#da7257',
  Rose: '#ca5b86',
  Violet: '#9674cf',
  Blue: '#538fd0',
  Teal: '#349f99',
  Moss: '#799b4c',
  Slate: '#8491a0',
}

const palette = Object.entries(colors)

export function FolderIcon({ color }: { color?: string }) {
  return (
    <span class="folder-icon" style={{ color }}>
      <Icon name="folder" size={16} filled={!!color} />
    </span>
  )
}

export function FolderShelf({
  folders,
  entries,
  folderId,
  busy,
  editFolder,
  select,
}: {
  folders: Folder[]
  entries: Entry[]
  folderId: string | null
  busy: boolean
  editFolder: (folder: Folder) => void
  select: (folderId: string | null) => void
}) {
  const shelf = useRef<HTMLDivElement>(null)
  // Reveal the current folder after Back without scrolling the surrounding drawer.
  useLayoutEffect(() => {
    const container = shelf.current
    const selected = container?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!container || !selected) return
    const top = selected.offsetTop - 3
    const bottom = selected.offsetTop + selected.offsetHeight + 3
    if (top < container.scrollTop) container.scrollTop = top
    else if (bottom > container.scrollTop + container.clientHeight)
      container.scrollTop = bottom - container.clientHeight
  }, [folderId, folders])
  const folderCounts = new Map<string, number>()
  for (const e of entries) {
    const key = e.folderId ?? ''
    folderCounts.set(key, (folderCounts.get(key) ?? 0) + 1)
  }
  return (
    <div ref={shelf} class="folder-shelf" role="group" aria-label="Filter by folder">
      <button type="button" class="pill" aria-pressed={folderId === null} onClick={() => select(null)}>
        All folders
      </button>
      {folders.map((f) => (
        <div class="folder-chip" key={f.id}>
          <button type="button" class="pill" aria-pressed={folderId === f.id} onClick={() => select(f.id)}>
            <FolderIcon color={f.color} />
            <span class="folder-name" title={f.name}>
              {f.name}
            </span>
            <span class="folder-count">{folderCounts.get(f.id) ?? 0}</span>
          </button>
          <IconButton
            name="edit"
            title={`Edit folder ${f.name}`}
            disabled={busy}
            click={() => editFolder(f)}
          />
        </div>
      ))}
      <button type="button" class="pill" aria-pressed={folderId === ''} onClick={() => select('')}>
        Unfiled <span class="folder-count">{folderCounts.get('') ?? 0}</span>
      </button>
    </div>
  )
}

export function FolderSelect({
  folders,
  value,
  change,
  label = 'Folder',
}: {
  folders: Folder[]
  value?: string
  change: (folderId?: string) => void
  label?: string
}) {
  if (!folders.length) return null
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value ?? ''}
        onChange={(e) => change(e.currentTarget.value || undefined)}
      >
        <option value="">Unfiled</option>
        {folders.map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </select>
    </label>
  )
}

export function FolderEditor({
  folder,
  folders,
  busy,
  run,
}: {
  folder?: Folder
  folders: Folder[]
  busy: boolean
  run: (action: Action) => void
}) {
  const [name, setName] = useState(folder?.name ?? '')
  const [color, setColor] = useState(folder?.color ?? palette[folders.length % palette.length][1])
  const [confirm, ask] = useState(false)
  const duplicate = folders.some((f) => f.id !== folder?.id && folderKey(f.name) === folderKey(name))
  const valid = name.trim() && !duplicate
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && valid && !confirm) run({ type: 'saveFolder', id: folder?.id, name, color })
      }}
    >
      <fieldset class="box stack" disabled={busy}>
        <label>
          Folder name
          <input
            value={name}
            required
            maxLength={folderNameLimit}
            placeholder="The northern coast"
            aria-invalid={duplicate}
            onInput={(e) => setName(e.currentTarget.value)}
          />
        </label>
        {duplicate && (
          <p class="warning" role="alert">
            A folder with that name already exists.
          </p>
        )}
        <div>
          <b>Folder color</b>
          <div class="swatches" role="group" aria-label="Folder color">
            {palette.map(([label, hex]) => (
              <button
                key={hex}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={color === hex}
                onClick={() => setColor(hex)}
              >
                <span style={{ backgroundColor: hex }}>
                  {color === hex && <Icon name="check" size={17} />}
                </span>
              </button>
            ))}
          </div>
        </div>
        <label class="row custom-color">
          <input type="color" value={color} onInput={(e) => setColor(e.currentTarget.value)} />
          Custom color
          <span class="hint">{color}</span>
        </label>
        <div class="folder-example row">
          <FolderIcon color={color} />
          {name.trim() || 'Folder preview'}
        </div>
        {folder ? (
          confirm ? (
            <div class="stack">
              <p>Delete this folder? Its entries will move to Unfiled. No entries will be deleted.</p>
              <div class="row actions">
                <button type="button" class="secondary" onClick={() => ask(false)}>
                  Keep folder
                </button>
                <button
                  type="button"
                  class="danger"
                  onClick={() => run({ type: 'deleteFolder', id: folder.id })}
                >
                  Delete folder
                </button>
              </div>
            </div>
          ) : (
            <button type="button" class="link danger" onClick={() => ask(true)}>
              <Icon name="trash" size={16} /> Delete folder
            </button>
          )
        ) : (
          <p class="hint">
            Choose a folder in the entry editor or use Bulk actions to move all visible entries at once.
          </p>
        )}
      </fieldset>
      {!confirm && (
        <footer>
          <button class="primary full" disabled={busy || !valid}>
            <Icon name="check" />
            {folder ? 'Save changes' : 'Create folder'}
          </button>
        </footer>
      )}
    </form>
  )
}
