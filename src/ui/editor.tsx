import { useState } from 'preact/hooks'
import type { Category, Draft, Entry, Folder } from '../world'
import { estimateTokens } from '../tokens'
import { Categories, Row } from './common'
import { FolderSelect } from './folders'
import { Icon } from './icons'

const placeholders = {
  history: 'The year the bells fell silent',
  characters: 'Mira, keeper of the keys',
  groups: 'The Lamplighters’ Guild',
}
const prompts = {
  history: 'What happened, and what traces remain?',
  characters: 'What do they want, and who ties them to this place?',
  groups: 'What holds them together, and what could divide them?',
}
export function Editor({
  entry,
  initial,
  folders,
  defaultFolder,
  category,
  save,
  remove,
  busy,
}: {
  entry?: Entry
  initial?: Draft
  folders: Folder[]
  defaultFolder?: string
  category: Category
  save: (entry: Draft) => void
  remove: () => void
  busy: boolean
}) {
  const source = entry ?? initial
  const [c, pick] = useState(source?.category ?? category)
  const [folderId, setFolder] = useState(source ? source.folderId : defaultFolder)
  const [title, setTitle] = useState(source?.title ?? '')
  const [text, setText] = useState(source?.text ?? '')
  const [words, setWords] = useState(source?.keywords.join(', ') ?? '')
  const [era, setEra] = useState(source?.era ?? '')
  const [enabled, enable] = useState(source?.enabled ?? true)
  const [pinned, pin] = useState(source?.pinned ?? false)
  const [inGeneration, setInGen] = useState(source?.inGeneration ?? true)
  const [confirm, ask] = useState(false)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy)
          save({
            category: c,
            folderId,
            title,
            text,
            keywords: words
              .split(',')
              .map((w) => w.trim())
              .filter(Boolean),
            era,
            enabled,
            pinned,
            inGeneration,
          })
      }}
    >
      <fieldset class="box stack" disabled={busy}>
        <Categories selected={[c]} pick={pick} />
        <label>
          Title
          <input
            required
            value={title}
            onInput={(e) => setTitle(e.currentTarget.value)}
            maxLength={120}
            placeholder={placeholders[c]}
          />
        </label>
        <div>
          <label>
            Lore
            <textarea
              required
              value={text}
              onInput={(e) => setText(e.currentTarget.value)}
              maxLength={16000}
              rows={7}
              placeholder={prompts[c]}
            />
          </label>
          <p class="hint">~{estimateTokens(text).toLocaleString()} / 4,000 tokens</p>
        </div>
        <div>
          <label>
            Scene keywords
            <input
              value={words}
              onInput={(e) => setWords(e.currentTarget.value)}
              placeholder="bell tower, Mira, curfew"
            />
          </label>
          <p class="hint">Separate names, aliases or places with commas. Titles also match automatically.</p>
        </div>
        <FolderSelect folders={folders} value={folderId} change={setFolder} />
        <label>
          Era or chapter
          <input
            value={era}
            onInput={(e) => setEra(e.currentTarget.value)}
            maxLength={80}
            placeholder="Optional · Before the opening, Three months later…"
          />
        </label>
        <Row
          title="Enabled in chat prompt"
          description="Available for scene matching and prompt injection"
          checked={enabled}
          change={enable}
        />
        <Row
          title="Pin to prompt"
          description="Always include in chat while enabled, even without a match"
          checked={pinned}
          change={pin}
        />
        <Row
          title="Include in lore generation"
          description="Send this fact as established canon when generating new lore"
          checked={inGeneration}
          change={setInGen}
        />
        {entry &&
          (confirm ? (
            <div class="row">
              <span class="grow">Delete this entry?</span>
              <button type="button" class="link" onClick={() => ask(false)}>
                Keep
              </button>
              <button type="button" class="danger" onClick={remove}>
                Delete
              </button>
            </div>
          ) : (
            <button type="button" class="link danger" onClick={() => ask(true)}>
              <Icon name="trash" size={16} /> Delete entry
            </button>
          ))}
      </fieldset>
      <footer>
        <button class="primary full" disabled={busy || !title.trim() || !text.trim()}>
          <Icon name="check" /> {entry ? 'Save changes' : 'Save entry'}
        </button>
      </footer>
    </form>
  )
}
