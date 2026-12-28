import { useEffect, useState } from 'preact/hooks'
import { Categories, IconButton, Row, Stepper } from './common'
import { Icon } from './icons'
import { direction, freedom, preset } from '../preset'
import { moments, type Moment } from '../moments'
import { categories, type Brief, type Model, type Snapshot } from '../world'

export type Connection = { id: string; name: string; model: string; active: boolean }
type Props = {
  data: Snapshot
  busy: boolean
  generate: (b: Brief) => void
  cancel: () => void
  connections: () => Promise<Connection[]>
  models: (connection: string) => Promise<Model[]>
}
const hints = {
  opening: 'What happened before the first scene?',
  scene: 'Which detail in this scene deserves a past?',
  skip: 'What changed while the story was away?',
}
const examples = {
  opening: 'The river dried up last year. Who still waits at the ferry?',
  scene: 'Why won’t the innkeeper accept the prince’s coins?',
  skip: 'The gates have reopened. How did the blockade change the market?',
}
export function Generator({ data, connections, models, busy, generate, cancel }: Props) {
  const [b, set] = useState<Brief>(() => ({
    ...data.world.author,
    moment: data.suggestion?.kind ?? 'scene',
    categories: [...categories],
    perCategory: 1,
    focus: '',
    elapsed: data.suggestion?.elapsed ?? '',
  }))
  const patch = (p: Partial<Brief>) => set((old) => ({ ...old, ...p }))
  const [profiles, setProfiles] = useState<Connection[]>()
  const [issue, setIssue] = useState('')
  const [reload, setReload] = useState(0)
  const [browse, setBrowse] = useState(false)
  const [choices, setChoices] = useState<Model[]>()
  const [modelIssue, setModelIssue] = useState('')
  const connection = profiles?.find((p) => p.id === b.connection)
  useEffect(() => {
    let live = true
    setIssue('')
    connections()
      .then((rows) => {
        if (!live) return
        setProfiles(rows)
        if (!b.connection) patch({ connection: (rows.find((r) => r.active) ?? rows[0])?.id ?? '' })
        if (!rows.length) setIssue('Save an LLM connection in Lumiverse, then refresh here.')
      })
      .catch(() => {
        if (live) setIssue('Could not load connections. Check Generation permission and refresh.')
      })
    return () => {
      live = false
    }
  }, [reload])
  useEffect(() => {
    if (!browse || !b.connection) return
    let live = true
    setChoices(undefined)
    setModelIssue('')
    models(b.connection)
      .then((list) => {
        if (!live) return
        if (!list.length) setModelIssue('This provider returned no models. You can enter an ID instead.')
        setChoices(list)
      })
      .catch(() => {
        if (live) setModelIssue('Cannot list models for this connection. You can still enter a model ID.')
      })
    return () => {
      live = false
    }
  }, [browse, b.connection])
  const total = b.perCategory * b.categories.length
  const effective = b.model.trim() || connection?.model
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (connection && effective && total && !busy) generate(b)
      }}
    >
      <fieldset disabled={busy} class="stack">
        <section class="box stack">
          <div class="row">
            <h3 class="grow">Writing model</h3>
            <IconButton
              title="Refresh connections"
              name="refresh"
              click={() => {
                setBrowse(false)
                setReload((v) => v + 1)
              }}
            />
          </div>
          {issue && (
            <p class="warning" role="alert">
              {issue}
            </p>
          )}
          <label>
            Saved connection
            <select
              required
              value={connection?.id ?? ''}
              onChange={(e) => {
                setBrowse(false)
                patch({ connection: e.currentTarget.value, model: '' })
              }}
            >
              {!connection && (
                <option value="" disabled>
                  {profiles || issue ? 'Choose a connection' : 'Loading connections…'}
                </option>
              )}
              {profiles?.map((p) => (
                <option value={p.id}>
                  {p.name}
                  {p.active ? ' · Active' : ''}
                </option>
              ))}
            </select>
          </label>
          {connection && (
            <>
              <div>
                <div class="row">
                  <label for="model" class="grow">
                    Model override
                  </label>
                  <button type="button" class="link" onClick={() => setBrowse(!browse)}>
                    {browse ? 'Hide list' : 'Browse models'}
                  </button>
                </div>
                {browse &&
                  (modelIssue ? (
                    <p class="hint">{modelIssue}</p>
                  ) : (
                    <select
                      aria-label="Available models"
                      value={choices?.some((m) => m.id === b.model) ? b.model : ''}
                      onChange={(e) => patch({ model: e.currentTarget.value })}
                    >
                      <option value="">{choices ? 'Use saved model' : 'Loading models…'}</option>
                      {choices?.map((m) => (
                        <option value={m.id}>{m.label === m.id ? m.id : `${m.label} · ${m.id}`}</option>
                      ))}
                    </select>
                  ))}
                <div class="input-wrap">
                  <input
                    id="model"
                    value={b.model}
                    placeholder={connection.model || 'Enter a model ID'}
                    maxLength={300}
                    onInput={(e) => patch({ model: e.currentTarget.value })}
                  />
                  {b.model && (
                    <IconButton name="close" title="Use saved model" click={() => patch({ model: '' })} />
                  )}
                </div>
                <p class="hint">
                  Blank uses {connection.model || 'the saved model'}. Your chat connection won’t change.
                </p>
              </div>
            </>
          )}
        </section>
        <section class="box stack">
          <h3>Story moment</h3>
          <div class="options">
            {(Object.keys(moments) as Moment[]).map((m) => (
              <button type="button" aria-pressed={b.moment === m} onClick={() => patch({ moment: m })}>
                <Icon name={m} />
                {moments[m]}
              </button>
            ))}
          </div>
          {b.moment === 'skip' && (
            <label>
              Time elapsed
              <input
                maxLength={160}
                value={b.elapsed}
                placeholder="Three months, until the thaw…"
                onInput={(e) => patch({ elapsed: e.currentTarget.value })}
              />
            </label>
          )}
          <label>
            {hints[b.moment]}
            <textarea
              rows={3}
              maxLength={2400}
              value={b.focus}
              onInput={(e) => patch({ focus: e.currentTarget.value })}
              placeholder={`Optional · ${examples[b.moment]}`}
            />
          </label>
          <label>
            Creative freedom
            <select
              value={b.freedom}
              onChange={(e) => patch({ freedom: e.currentTarget.value as Brief['freedom'] })}
            >
              <option value="close">Stay close to canon</option>
              <option value="balanced">Expand existing threads</option>
              <option value="bold">Introduce bold new threads</option>
            </select>
          </label>
        </section>
        <section class="box stack">
          <h3>What to create</h3>
          <Categories
            selected={b.categories}
            pick={(c) =>
              patch({
                categories: b.categories.includes(c)
                  ? b.categories.filter((v) => v !== c)
                  : [...b.categories, c],
              })
            }
          />
          <Stepper
            label="Entries per category"
            value={b.perCategory}
            max={3}
            set={(n) => patch({ perCategory: n })}
          />
          {!total && <p class="warning">Select at least one category.</p>}
        </section>
        <section class="box stack">
          <h3>Story context</h3>
          <p class="hint">
            Your brief and enabled lore are sent to the selected provider, prioritizing pins and scene
            matches.
          </p>
          <Row
            title="Recent chat"
            description="Up to 12 visible turns"
            checked={b.recent}
            change={(recent) => patch({ recent })}
          />
          <Row
            title="Main character card"
            description="Name, description, personality and scenario, if available"
            checked={b.character}
            change={(character) => patch({ character })}
          />
          <details>
            <summary>Read the writing preset</summary>
            <p class="prose">
              {preset}
              {'\n\n'}
              {direction[b.moment]}
              {'\n'}
              {freedom[b.freedom]}
            </p>
          </details>
        </section>
      </fieldset>
      <footer>
        {busy ? (
          <div class="row">
            <b role="status" class="grow">
              Writing living history…
            </b>
            <button type="button" class="secondary" onClick={cancel}>
              Stop
            </button>
          </div>
        ) : (
          <>
            <p class="hint">{effective ? `${effective} · ` : ''}New entries become active immediately.</p>
            <button class="primary full" disabled={!connection || !effective || !total}>
              <Icon name="magic" /> Generate {total} {total === 1 ? 'entry' : 'entries'}
            </button>
          </>
        )}
      </footer>
    </form>
  )
}
