import { useState } from 'preact/hooks'
import { formatLore } from '../recall'
import type { Match, Snapshot } from '../world'
import { Icon } from './icons'

// Pinned entries have no count limit. Keep the rest of the drawer within reach.
const visibleMatches = 6

export function PromptPreview({ data, jump }: { data: Snapshot; jump?: (id: string) => void }) {
  const {
    preview,
    world: { entries },
  } = data
  const [readText, setReadText] = useState(false)
  const titles = new Map(entries.map((entry) => [entry.id, entry.title]))
  const remaining = preview.length - visibleMatches

  function match({ id, reason }: Match) {
    const title = titles.get(id)
    return (
      <div class="row match" key={id}>
        {jump ? (
          <button type="button" class="link grow" aria-label={`Jump to ${title}`} onClick={() => jump(id)}>
            {title} <Icon name="right" size={14} />
          </button>
        ) : (
          <b class="grow">{title}</b>
        )}
        <span title={reason}>{reason}</span>
      </div>
    )
  }

  return (
    <section class="box stack prompt-preview" id="prompt-preview" aria-label="Prompt preview">
      {!jump && <h3>Prompt preview</h3>}
      {preview.length ? (
        <>
          <div>{preview.slice(0, visibleMatches).map(match)}</div>
          {remaining > 0 && (
            <details>
              <summary>
                {remaining} more {remaining === 1 ? 'entry' : 'entries'}
              </summary>
              {preview.slice(visibleMatches).map(match)}
            </details>
          )}
          <details onToggle={(e) => setReadText(e.currentTarget.open)}>
            <summary>Read the inserted text</summary>
            {readText && <p class="prose">{formatLore(entries, preview)}</p>}
          </details>
        </>
      ) : (
        <p>No matches yet. Pin an entry or mention its title or keywords in chat.</p>
      )}
      <p class="hint">
        Based on visible turns. Check Lumiverse’s Prompt Breakdown for the actual assembled request.
      </p>
    </section>
  )
}
