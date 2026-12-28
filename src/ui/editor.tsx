import { useState } from 'preact/hooks'
import type { Category, Draft, Entry } from '../world'
import { Categories, Row } from './common'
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
  category,
  save,
  remove,
  busy,
}: {
  entry?: Entry
  category: Category
  save: (entry: Draft) => void
  remove: () => void
  busy: boolean
}) {
  const [c, pick] = useState(entry?.category ?? category)
  const [title, setTitle] = useState(entry?.title ?? '')
  const [text, setText] = useState(entry?.text ?? '')
  const [words, setWords] = useState(entry?.keywords.join(', ') ?? '')
  const [enabled, enable] = useState(entry?.enabled ?? true)
  const [pinned, pin] = useState(entry?.pinned ?? false)
  const [confirm, ask] = useState(false)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy)
          save({
            category: c,
            title,
            text,
            keywords: words
              .split(',')
              .map((w) => w.trim())
              .filter(Boolean),
            enabled,
            pinned,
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
        <label>
          Lore
          <textarea
            required
            value={text}
            onInput={(e) => setText(e.currentTarget.value)}
            maxLength={2400}
            rows={7}
            placeholder={prompts[c]}
          />
        </label>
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
        <Row
          title="Enabled"
          description="Available for scene matching and generation"
          checked={enabled}
          change={enable}
        />
        <Row
          title="Pin to prompt"
          description="Always include while enabled, even without a match"
          checked={pinned}
          change={pin}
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
