import { useEffect, useState } from 'preact/hooks'
import { Categories, IconButton, Row, Stepper } from './common'
import { Icon } from './icons'
import { direction, freedom, preset, sparks } from '../preset'
import { moments, type Moment } from '../moments'
import {
  categories,
  reasoningModes,
  type Brief,
  type Entry,
  type Model,
  type ReasoningMode,
  type Snapshot,
} from '../world'

export type Connection = { id: string; name: string; model: string; active: boolean }
type Props = {
  data: Snapshot
  seed?: Entry
  clearSeed: () => void
  busy: boolean
  generate: (b: Brief) => void
  cancel: () => void
  connections: () => Promise<Connection[]>
  models: (connection: string) => Promise<Model[]>
}
const hints: Record<Moment, string> = {
  opening: 'What happened before the first scene?',
  scene: 'Which detail in this scene deserves a past?',
  skip: 'What changed while the story was away?',
  capture: 'Which people, places or facts from recent turns should be recorded?',
}
const examples: Record<Moment, string> = {
  opening: 'The river dried up last year. Who still waits at the ferry?',
  scene: 'Why won’t the innkeeper accept the prince’s coins?',
  skip: 'The gates have reopened. How did the blockade change the market?',
  capture: 'Focus on the ferryman’s family and the toll rules we just established.',
}
const reasoningLabels: Record<ReasoningMode, string> = {
  inherit: 'Inherit',
  off: 'Off',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}
const tokenPresets = [
  { value: 0, label: 'Auto' },
  { value: 4096, label: '4k' },
  { value: 8192, label: '8k' },
  { value: 16384, label: '16k' },
]

function clampInt(raw: string, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(raw, 10)
  if (Number.isNaN(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

export function Generator({ data, seed, clearSeed, connections, models, busy, generate, cancel }: Props) {
  const [b, set] = useState<Brief>(() => ({
    ...data.world.author,
    moment: seed ? 'scene' : (data.suggestion?.kind ?? (data.world.entries.length ? 'scene' : 'opening')),
    categories: [...categories],
    perCategory: 1,
    focus: seed ? `Weave connected lore around "${seed.title}".` : '',
    elapsed: seed ? '' : (data.suggestion?.elapsed ?? ''),
    era: '',
    seedId: seed?.id,
    tone: data.world.tone,
    customPreset: data.world.customPreset,
  }))
  const patch = (p: Partial<Brief>) => set((old) => ({ ...old, ...p }))
  const [profiles, setProfiles] = useState<Connection[]>()
  const [issue, setIssue] = useState('')
  const [reload, setReload] = useState(0)
  const [browse, setBrowse] = useState(false)
  const [choices, setChoices] = useState<Model[]>()
  const [modelIssue, setModelIssue] = useState('')
  const [sparkOffset, setSparkOffset] = useState(0)
  const [maxTokensText, setMaxTokensText] = useState(() => String(data.world.author.maxTokens))
  const connection = profiles?.find((p) => p.id === b.connection)
  const includedCount = data.world.entries.filter((e) => e.inGeneration).length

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
  const momentSparks = sparks[b.moment]
  const visibleSparks = [0, 1, 2].map((i) => momentSparks[(sparkOffset + i) % momentSparks.length])
  const tokenError = b.maxTokens !== 0 && (b.maxTokens < 256 || b.maxTokens > 65536)

  function applySpark(text: string) {
    patch({ focus: b.focus.trim() ? `${b.focus.trim()}\n${text}` : text })
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (connection && effective && total && !tokenError && !busy) generate(b)
      }}
    >
      <fieldset disabled={busy} class="stack">
        {seed && b.seedId && (
          <aside class="seed row">
            <Icon name="link" size={16} />
            <span class="grow">
              <b>Weaving from {seed.title}</b>
              <span class="hint">
                New entries will anchor to this {seed.category.slice(0, -1) || 'entry'}.
              </span>
            </span>
            <IconButton
              name="close"
              title="Detach anchor entry"
              click={() => {
                clearSeed()
                patch({ seedId: undefined })
              }}
            />
          </aside>
        )}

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
              <div>
                <label>Thinking effort</label>
                <div class="pills" role="group" aria-label="Thinking effort">
                  {reasoningModes.map((mode) => (
                    <button
                      type="button"
                      class="pill"
                      aria-pressed={b.reasoning === mode}
                      onClick={() => patch({ reasoning: mode })}
                    >
                      {reasoningLabels[mode]}
                    </button>
                  ))}
                </div>
                <p class="hint">
                  Inherit uses your Lumiverse connection setting. Set Off for faster, direct JSON output.
                </p>
              </div>
            </>
          )}
        </section>

        <section class="box stack">
          <h3>Story moment</h3>
          <div class="options grid-2">
            {(Object.keys(moments) as Moment[]).map((m) => (
              <button
                type="button"
                aria-pressed={b.moment === m}
                onClick={() => {
                  setSparkOffset(0)
                  patch({ moment: m })
                }}
              >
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
          <div class="sparks-box">
            <div class="row">
              <span class="hint grow">Idea sparks</span>
              <button
                type="button"
                class="link"
                onClick={() => setSparkOffset((n) => (n + 3) % momentSparks.length)}
              >
                <Icon name="dice" size={14} /> Shuffle
              </button>
            </div>
            <div class="sparks">
              {visibleSparks.map((text) => (
                <button type="button" class="spark" onClick={() => applySpark(text)}>
                  + {text}
                </button>
              ))}
            </div>
          </div>
          <label>
            World tone &amp; lens
            <input
              maxLength={600}
              value={b.tone}
              placeholder="Optional · Melancholy folk fantasy, low magic, focus on trade…"
              onInput={(e) => patch({ tone: e.currentTarget.value })}
            />
          </label>
          <div class="row two-col">
            <label class="grow">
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
            <label class="grow">
              Era tag
              <input
                maxLength={80}
                value={b.era}
                placeholder="Auto from moment"
                onInput={(e) => patch({ era: e.currentTarget.value })}
              />
            </label>
          </div>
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
          <Row
            title="Include new entries in future generation"
            description="Turn off to keep newly generated facts out of future lore-generation context"
            checked={b.newInGeneration}
            change={(newInGeneration) => patch({ newInGeneration })}
          />
          {!total && <p class="warning">Select at least one category.</p>}
        </section>

        <section class="box stack">
          <h3>Story context &amp; limits</h3>
          <Row
            title="Include existing world lore"
            description={
              data.world.entries.length
                ? `${includedCount} of ${data.world.entries.length} entries marked for generation`
                : 'Send saved entries marked for generation'
            }
            checked={b.includeLore}
            change={(includeLore) => patch({ includeLore })}
          />
          <Row
            title="Recent chat"
            description={`Up to ${b.contextTurns} visible turns (${b.turnChars} chars each)`}
            checked={b.recent}
            change={(recent) => patch({ recent })}
          />
          <Row
            title="Main character card"
            description={`Name, description, personality and scenario (up to ${b.cardChars} chars)`}
            checked={b.character}
            change={(character) => patch({ character })}
          />
          <Row
            title="Card greeting, examples & tags"
            description={`First & alternate greetings, example dialogue, creator notes and tags (up to ${b.cardExtrasChars} chars)`}
            checked={b.cardExtras}
            change={(cardExtras) => patch({ cardExtras })}
          />
          <Row
            title="Lumiverse World Books"
            description={`Character-attached and globally active lorebooks (up to ${b.worldBookBudget} chars)`}
            checked={b.worldBooks}
            change={(worldBooks) => patch({ worldBooks })}
          />
          <details>
            <summary>Token &amp; context limits</summary>
            <div class="stack limits-body">
              <div>
                <label for="max-tokens">Max output tokens</label>
                <div class="pills" role="group" aria-label="Max output token presets">
                  {tokenPresets.map((opt) => (
                    <button
                      type="button"
                      class="pill"
                      aria-pressed={b.maxTokens === opt.value}
                      onClick={() => {
                        setMaxTokensText(String(opt.value))
                        patch({ maxTokens: opt.value })
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <input
                  id="max-tokens"
                  type="number"
                  min={0}
                  max={65536}
                  step={256}
                  value={maxTokensText}
                  onInput={(e) => {
                    const raw = e.currentTarget.value
                    setMaxTokensText(raw)
                    if (raw.trim() === '') {
                      patch({ maxTokens: 0 })
                      return
                    }
                    const n = Number.parseInt(raw, 10)
                    if (!Number.isNaN(n)) patch({ maxTokens: Math.max(0, Math.min(65536, n)) })
                  }}
                  onBlur={() => {
                    if (maxTokensText.trim() === '') setMaxTokensText('0')
                  }}
                />
                <p class="hint">
                  0 = Auto (8,192+ with reasoning headroom). Custom values accept 256–65,536.
                </p>
                {tokenError && <p class="warning">Use 0 for Auto, or between 256 and 65,536 tokens.</p>}
              </div>
              <div class="limits-grid">
                <label>
                  Recent turns (1–40)
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={b.contextTurns}
                    onChange={(e) =>
                      patch({ contextTurns: clampInt(e.currentTarget.value, b.contextTurns, 1, 40) })
                    }
                  />
                </label>
                <label>
                  Chars per turn
                  <input
                    type="number"
                    min={200}
                    max={6000}
                    step={100}
                    value={b.turnChars}
                    onChange={(e) =>
                      patch({ turnChars: clampInt(e.currentTarget.value, b.turnChars, 200, 6000) })
                    }
                  />
                </label>
                <label>
                  Lore budget (chars)
                  <input
                    type="number"
                    min={0}
                    max={64000}
                    step={1000}
                    value={b.loreBudget}
                    onChange={(e) =>
                      patch({ loreBudget: clampInt(e.currentTarget.value, b.loreBudget, 0, 64000) })
                    }
                  />
                </label>
                <label>
                  Card budget (chars)
                  <input
                    type="number"
                    min={500}
                    max={16000}
                    step={500}
                    value={b.cardChars}
                    onChange={(e) =>
                      patch({ cardChars: clampInt(e.currentTarget.value, b.cardChars, 500, 16000) })
                    }
                  />
                </label>
                <label>
                  Card extras (chars)
                  <input
                    type="number"
                    min={500}
                    max={16000}
                    step={500}
                    value={b.cardExtrasChars}
                    onChange={(e) =>
                      patch({
                        cardExtrasChars: clampInt(e.currentTarget.value, b.cardExtrasChars, 500, 16000),
                      })
                    }
                  />
                </label>
                <label>
                  World Books (chars)
                  <input
                    type="number"
                    min={0}
                    max={64000}
                    step={1000}
                    value={b.worldBookBudget}
                    onChange={(e) =>
                      patch({ worldBookBudget: clampInt(e.currentTarget.value, b.worldBookBudget, 0, 64000) })
                    }
                  />
                </label>
              </div>
            </div>
          </details>
          <details>
            <summary>Customize the writing preset</summary>
            <div class="stack limits-body">
              <textarea
                aria-label="Custom writing preset"
                rows={7}
                maxLength={8000}
                value={b.customPreset || preset}
                onInput={(e) => {
                  const val = e.currentTarget.value
                  patch({ customPreset: val.trim() === preset.trim() ? '' : val })
                }}
              />
              <div class="row">
                <span class="hint grow">
                  {b.customPreset.trim()
                    ? 'Using custom preset for this chat.'
                    : 'Using built-in living-history preset.'}
                </span>
                {b.customPreset.trim() && (
                  <button type="button" class="link" onClick={() => patch({ customPreset: '' })}>
                    Reset to default
                  </button>
                )}
              </div>
              <p class="prose">
                {direction[b.moment]}
                {'\n'}
                {freedom[b.freedom]}
              </p>
            </div>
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
            <p class="hint">
              {effective ? `${effective} · ` : ''}
              {b.maxTokens > 0 ? `${b.maxTokens.toLocaleString()} max tok · ` : ''}
              New entries enter chat immediately.
            </p>
            <button class="primary full" disabled={!connection || !effective || !total || tokenError}>
              <Icon name="magic" /> Generate {total} {total === 1 ? 'entry' : 'entries'}
            </button>
          </>
        )}
      </footer>
    </form>
  )
}
