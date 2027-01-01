import { useEffect, useRef, useState } from 'preact/hooks'
import { Categories, Disclosure, IconButton, Row } from './common'
import { FolderSelect } from './folders'
import { Icon } from './icons'
import { direction, freedom, preset, sparks } from '../preset'
import { moments, type Moment } from '../moments'
import { availableMacros, buildLengthDirective, computeWaveSize, lengthBand } from '../generation'
import {
  categories,
  isSafeRegex,
  lengthModes,
  names,
  reasoningModes,
  type Author,
  type Brief,
  type Category,
  type Entry,
  type LengthMode,
  type Model,
  type PresetRule,
  type ProgressMessage,
  type ReasoningMode,
  type Snapshot,
} from '../world'

export type Connection = { id: string; name: string; model: string; active: boolean }
type Props = {
  data: Snapshot
  seed?: Entry
  category?: Category
  defaultFolder?: string
  clearSeed: () => void
  busy: boolean
  progress: ProgressMessage | null
  generate: (b: Brief) => void
  cancel: () => void
  saveAuthor: (patch: Partial<Author>) => void
  saveWorldMeta: (meta: { tone?: string; customPreset?: string; presetRules?: PresetRule[] }) => void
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
const singularCategory: Record<Category, string> = {
  history: 'history entry',
  characters: 'character',
  groups: 'group',
}
const reasoningLabels: Record<ReasoningMode, string> = {
  inherit: 'Inherit (connection default)',
  off: 'Off',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high (xhigh)',
  max: 'Max',
}
const lengthModeLabels: Record<LengthMode, string> = {
  around: 'Flexible',
  enforce: 'Target band',
  ceiling: 'Hard ceiling',
}
const batchPresets = [1, 3, 5, 10, 25, 50, 100]
const entryLengthPresets = [
  { value: 120, label: '120 · Compact' },
  { value: 250, label: '250 · Rich' },
  { value: 500, label: '500 · Chronicle' },
  { value: 1000, label: '1000 · Deep' },
]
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

export function Generator({
  data,
  seed,
  category,
  defaultFolder,
  clearSeed,
  connections,
  models,
  busy,
  progress,
  generate,
  cancel,
  saveAuthor,
  saveWorldMeta,
}: Props) {
  const [b, set] = useState<Brief>(() => ({
    ...data.world.author,
    moment: seed ? 'scene' : (data.suggestion?.kind ?? (data.world.entries.length ? 'scene' : 'opening')),
    categories: category ? [category] : [...categories],
    perCategory: 1,
    focus: '',
    elapsed: seed ? '' : (data.suggestion?.elapsed ?? ''),
    era: '',
    seedId: seed?.id,
    folderId: defaultFolder,
    tone: data.world.tone,
    customPreset: data.world.customPreset,
    presetRules: data.world.presetRules ?? [],
  }))
  const patch = (p: Partial<Brief>) => set((old) => ({ ...old, ...p }))
  const [profiles, setProfiles] = useState<Connection[]>()
  const [issue, setIssue] = useState('')
  const [reload, setReload] = useState(0)
  const [browse, setBrowse] = useState(false)
  const [choices, setChoices] = useState<Model[]>()
  const [modelIssue, setModelIssue] = useState('')
  const [sparkOffset, setSparkOffset] = useState(0)
  const [perCatText, setPerCatText] = useState('1')
  const [entryTokensText, setEntryTokensText] = useState(() => String(data.world.author.entryTokens))
  const [maxTokensText, setMaxTokensText] = useState(() => String(data.world.author.maxTokens))
  const [limitText, setLimitText] = useState(() => ({
    contextTurns: String(data.world.author.contextTurns),
    turnTokens: String(data.world.author.turnTokens),
    loreTokens: String(data.world.author.loreTokens),
    cardTokens: String(data.world.author.cardTokens),
    cardExtrasTokens: String(data.world.author.cardExtrasTokens),
    worldBookTokens: String(data.world.author.worldBookTokens),
  }))
  const [presetDraft, setPresetDraft] = useState(() => data.world.customPreset || preset)
  const presetAreaRef = useRef<HTMLTextAreaElement>(null)

  const metaTimer = useRef<ReturnType<typeof setTimeout>>()
  const pendingMeta = useRef<{ tone?: string; customPreset?: string; presetRules?: PresetRule[] }>({})
  const saveMetaRef = useRef(saveWorldMeta)
  saveMetaRef.current = saveWorldMeta
  function flushMeta() {
    clearTimeout(metaTimer.current)
    const merged = pendingMeta.current
    if (!Object.keys(merged).length) return
    pendingMeta.current = {}
    saveMetaRef.current(merged)
  }
  function persistMeta(
    next: { tone?: string; customPreset?: string; presetRules?: PresetRule[] },
    debounce = false,
  ) {
    pendingMeta.current = { ...pendingMeta.current, ...next }
    clearTimeout(metaTimer.current)
    if (debounce) metaTimer.current = setTimeout(flushMeta, 320)
    else flushMeta()
  }

  const saveTimer = useRef<ReturnType<typeof setTimeout>>()
  const pendingPatch = useRef<Partial<Author>>({})
  const saveAuthorRef = useRef(saveAuthor)
  saveAuthorRef.current = saveAuthor

  function flushAuthor() {
    clearTimeout(saveTimer.current)
    const merged = pendingPatch.current
    if (!Object.keys(merged).length) return
    pendingPatch.current = {}
    saveAuthorRef.current(merged)
  }

  function persistAuthor(next: Partial<Author>, debounce = false) {
    pendingPatch.current = { ...pendingPatch.current, ...next }
    clearTimeout(saveTimer.current)
    if (debounce) {
      saveTimer.current = setTimeout(flushAuthor, 320)
    } else {
      flushAuthor()
    }
  }

  useEffect(
    () => () => {
      flushAuthor()
      flushMeta()
    },
    [],
  )

  const connection = profiles?.find((p) => p.id === b.connection)
  const includedCount = data.world.entries.filter((e) => e.inGeneration).length

  useEffect(() => {
    let live = true
    setIssue('')
    connections()
      .then((rows) => {
        if (!live) return
        setProfiles(rows)
        const fallback = (rows.find((r) => r.active) ?? rows[0])?.id ?? ''
        if (!b.connection && fallback) {
          patch({ connection: fallback })
          persistAuthor({ connection: fallback })
        } else if (b.connection && rows.length && !rows.some((r) => r.id === b.connection) && fallback) {
          patch({ connection: fallback, model: '' })
          persistAuthor({ connection: fallback, model: '' })
        }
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
        if (!list.length) {
          setBrowse(false)
          setModelIssue('This provider returned no models. You can enter an ID instead.')
        }
        setChoices(list)
      })
      .catch(() => {
        if (!live) return
        setBrowse(false)
        setModelIssue('Cannot list models for this connection. You can still enter a model ID.')
      })
    return () => {
      live = false
    }
  }, [browse, b.connection])

  const trimmedPerCat = perCatText.trim()
  const parsedPerCat = trimmedPerCat === '' ? b.perCategory : Number(trimmedPerCat)
  const perCatError =
    trimmedPerCat === '' || !Number.isInteger(parsedPerCat) || parsedPerCat < 1 || parsedPerCat > 100

  const trimmedEntryTok = entryTokensText.trim()
  const parsedEntryTok = trimmedEntryTok === '' ? b.entryTokens : Number(trimmedEntryTok)
  const entryTokError =
    trimmedEntryTok === '' ||
    !Number.isInteger(parsedEntryTok) ||
    parsedEntryTok < 60 ||
    parsedEntryTok > 2000

  const trimmedTokens = maxTokensText.trim()
  const parsedTokens = trimmedTokens === '' ? 0 : Number(trimmedTokens)
  const tokenError =
    trimmedTokens !== '' &&
    (!Number.isInteger(parsedTokens) ||
      parsedTokens < 0 ||
      (parsedTokens > 0 && (parsedTokens < 256 || parsedTokens > 65536)))

  const effectivePerCat = perCatError ? b.perCategory : parsedPerCat
  const effectiveEntryTok = entryTokError ? b.entryTokens : parsedEntryTok
  const total = effectivePerCat * b.categories.length
  const effectiveMaxTok = tokenError ? b.maxTokens : parsedTokens
  const estWaveSize = computeWaveSize({
    entryTokens: effectiveEntryTok,
    maxTokens: effectiveMaxTok,
    reasoning: b.reasoning,
  })
  const estWaves = Math.max(1, Math.ceil(total / estWaveSize))
  const effective = b.model.trim() || connection?.model
  const modelSummary = connection
    ? [
        connection.name,
        effective || 'Enter a model ID',
        b.reasoning !== 'inherit' && `Thinking: ${reasoningLabels[b.reasoning]}`,
      ]
        .filter(Boolean)
        .join(' · ')
    : issue || 'Loading connections…'
  const sources = [
    b.includeLore && b.loreTokens > 0 && 'World lore',
    b.recent && 'Recent chat',
    b.character && 'Main card',
    b.cardExtras && 'Card extras',
    b.worldBooks && b.worldBookTokens > 0 && 'World Books',
  ].filter(Boolean)
  const momentSparks = sparks[b.moment]
  const visibleSparks = [0, 1, 2].map((i) => momentSparks[(sparkOffset + i) % momentSparks.length])
  const band = lengthBand(effectiveEntryTok, b.lengthMode)

  const ruleSummary = b.presetRules.length
    ? `${b.presetRules.length} ${b.presetRules.length === 1 ? 'rule' : 'rules'}`
    : 'Macros and find/replace'
  const invalidRule = b.presetRules.find(
    (r) =>
      r.enabled &&
      r.isRegex &&
      r.find.length > 0 &&
      !isSafeRegex(r.find, typeof r.flags === 'string' ? r.flags : 'g'),
  )

  function applySpark(text: string) {
    patch({ focus: b.focus.trim() ? `${b.focus.trim()}\n${text}` : text })
  }

  function insertMacro(macro: string) {
    const el = presetAreaRef.current
    const start = el?.selectionStart ?? presetDraft.length
    const end = el?.selectionEnd ?? presetDraft.length
    const next = `${presetDraft.slice(0, start)}${macro}${presetDraft.slice(end)}`
    const customPreset = next.trim() === preset.trim() ? '' : next
    setPresetDraft(next)
    patch({ customPreset })
    persistMeta({ customPreset }, true)
    const caret = start + macro.length
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(caret, caret)
    })
  }

  function addRule() {
    if (b.presetRules.length >= 12) return
    const next: PresetRule = {
      id: `r-${Date.now()}-${b.presetRules.length}`,
      enabled: true,
      find: '',
      replace: '',
      isRegex: false,
      flags: 'g',
    }
    const nextRules = [...b.presetRules, next]
    patch({ presetRules: nextRules })
    persistMeta({ presetRules: nextRules }, true)
  }

  function updateRule(id: string, change: Partial<PresetRule>) {
    const nextRules = b.presetRules.map((r) => (r.id === id ? { ...r, ...change } : r))
    patch({ presetRules: nextRules })
    persistMeta({ presetRules: nextRules }, true)
  }

  function removeRule(id: string) {
    const nextRules = b.presetRules.filter((r) => r.id !== id)
    patch({ presetRules: nextRules })
    persistMeta({ presetRules: nextRules })
  }

  function validationMessage() {
    if (!connection || !effective) return 'Review writing model'
    if (!total) return 'Select at least one category'
    if (perCatError) return 'Review entries per category'
    if (entryTokError) return 'Review tokens per entry'
    if (tokenError) return 'Review max output tokens'
    if (invalidRule) return 'Review invalid prompt rule'
    return ''
  }
  const review = validationMessage()

  function reviewField(form: HTMLFormElement | null) {
    const field = form?.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (!field) return
    const section = field.closest('details')
    if (section) section.open = true
    const control = field.querySelector('button') ?? field
    control.focus({ preventScroll: true })
    field.scrollIntoView({ block: 'center' })
  }

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.completed / progress.total) * 100))
      : 0

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (!review && !busy) {
          clearTimeout(saveTimer.current)
          clearTimeout(metaTimer.current)
          pendingPatch.current = {}
          pendingMeta.current = {}
          generate({
            ...b,
            perCategory: parsedPerCat,
            entryTokens: parsedEntryTok,
            maxTokens: parsedTokens,
          })
        }
      }}
    >
      <fieldset disabled={busy} class="stack">
        {seed && b.seedId && (
          <aside class="seed row">
            <Icon name="link" size={16} />
            <span class="grow">
              <b>Weaving from {seed.title}</b>
              <span class="hint">New entries will anchor to this {singularCategory[seed.category]}.</span>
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

        <Disclosure
          icon="magic"
          title="Writing model"
          note={modelSummary}
          reveal={!!issue || (!!connection && !effective)}
        >
          <div class="row">
            <p class="grow hint">For lore generation only. Your chat connection won’t change.</p>
            <IconButton
              title="Refresh connections"
              name="refresh"
              click={() => {
                setBrowse(false)
                setModelIssue('')
                setReload((v) => v + 1)
              }}
            />
          </div>
          {issue && (
            <p class="warning" role="alert" aria-invalid={!connection} tabIndex={-1}>
              {issue}
            </p>
          )}
          {!!profiles?.length && (
            <label>
              Saved connection
              <select
                required
                aria-invalid={!connection}
                value={connection?.id ?? ''}
                onChange={(e) => {
                  const nextConn = e.currentTarget.value
                  setBrowse(false)
                  setModelIssue('')
                  patch({ connection: nextConn, model: '' })
                  persistAuthor({ connection: nextConn, model: '' })
                }}
              >
                {!connection && (
                  <option value="" disabled>
                    Choose a connection
                  </option>
                )}
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.active ? ' · Active' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          {connection && (
            <>
              <div>
                <div class="row">
                  <label for="model" class="grow">
                    Model override
                  </label>
                  <button type="button" class="link" onClick={() => setBrowse(!browse)}>
                    {browse ? 'Enter model ID' : 'Browse models'}
                  </button>
                </div>
                {modelIssue && <p class="hint">{modelIssue}</p>}
                {browse ? (
                  <select
                    id="model"
                    aria-label="Available models"
                    aria-invalid={!effective}
                    value={b.model}
                    onChange={(e) => {
                      const nextModel = e.currentTarget.value
                      patch({ model: nextModel })
                      persistAuthor({ model: nextModel })
                    }}
                  >
                    <option value="">
                      {choices
                        ? `Use saved model${connection.model ? ` · ${connection.model}` : ''}`
                        : 'Loading models…'}
                    </option>
                    {b.model && !choices?.some((m) => m.id === b.model) && (
                      <option value={b.model}>{b.model}</option>
                    )}
                    {choices?.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label === m.id ? m.id : `${m.label} · ${m.id}`}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div class="input-wrap">
                    <input
                      id="model"
                      value={b.model}
                      aria-invalid={!effective}
                      placeholder={connection.model ? `Use ${connection.model}` : 'Enter a model ID'}
                      maxLength={300}
                      onInput={(e) => {
                        const nextModel = e.currentTarget.value
                        patch({ model: nextModel })
                        persistAuthor({ model: nextModel }, true)
                      }}
                      onBlur={flushAuthor}
                    />
                    {b.model && (
                      <IconButton
                        name="close"
                        title="Use saved model"
                        click={() => {
                          patch({ model: '' })
                          persistAuthor({ model: '' })
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
              <div>
                <label>
                  Thinking effort
                  <select
                    value={b.reasoning}
                    onChange={(e) => {
                      const nextReasoning = e.currentTarget.value as ReasoningMode
                      patch({ reasoning: nextReasoning })
                      persistAuthor({ reasoning: nextReasoning })
                    }}
                  >
                    {reasoningModes.map((mode) => (
                      <option value={mode}>{reasoningLabels[mode]}</option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}
        </Disclosure>

        <section class="box stack">
          <h3>Story moment</h3>
          <div class="options grid-2" role="group" aria-label="Story moment">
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
              maxLength={3200}
              value={b.focus}
              onInput={(e) => patch({ focus: e.currentTarget.value })}
              placeholder={`Optional · ${examples[b.moment]}`}
            />
          </label>
          <details class="sparks-box">
            <summary>Idea sparks</summary>
            <div class="row">
              <span class="hint grow">Choose an idea to add it to your brief.</span>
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
          </details>
          <label>
            World tone &amp; lens
            <textarea
              rows={2}
              maxLength={800}
              value={b.tone}
              placeholder="Optional · Melancholy folk fantasy, low magic, focus on trade…"
              onInput={(e) => {
                const tone = e.currentTarget.value
                patch({ tone })
                persistMeta({ tone }, true)
              }}
              onBlur={flushMeta}
            />
          </label>
          <div class="row two-col">
            <label class="grow">
              Creative freedom
              <select
                value={b.freedom}
                onChange={(e) => {
                  const val = e.currentTarget.value as Brief['freedom']
                  patch({ freedom: val })
                  persistAuthor({ freedom: val }, true)
                }}
              >
                <option value="close">Stay close to canon</option>
                <option value="balanced">Expand threads</option>
                <option value="bold">Bold new threads</option>
              </select>
            </label>
            <label class="grow">
              Era tag
              <input
                maxLength={100}
                value={b.era}
                placeholder="Auto from moment"
                onInput={(e) => patch({ era: e.currentTarget.value })}
              />
            </label>
          </div>
        </section>

        <section class="box stack">
          <h3>What to create</h3>
          <FolderSelect
            label="Folder for new entries"
            folders={data.world.folders}
            value={b.folderId}
            change={(folderId) => patch({ folderId })}
          />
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
          <div>
            <div class="row">
              <label for="per-category" class="grow">
                Entries per category (1–100)
              </label>
              <div class="stepper">
                <button
                  type="button"
                  aria-label="Decrease entries per category"
                  disabled={effectivePerCat <= 1}
                  onClick={() => {
                    const next = Math.max(1, effectivePerCat - 1)
                    setPerCatText(String(next))
                    patch({ perCategory: next })
                  }}
                >
                  −
                </button>
                <input
                  id="per-category"
                  class="stepper-input"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={perCatText}
                  aria-invalid={perCatError}
                  onInput={(e) => {
                    const raw = e.currentTarget.value
                    setPerCatText(raw)
                    const n = Number(raw.trim())
                    if (Number.isInteger(n) && n >= 1 && n <= 100) patch({ perCategory: n })
                  }}
                />
                <button
                  type="button"
                  aria-label="Increase entries per category"
                  disabled={effectivePerCat >= 100}
                  onClick={() => {
                    const next = Math.min(100, effectivePerCat + 1)
                    setPerCatText(String(next))
                    patch({ perCategory: next })
                  }}
                >
                  +
                </button>
              </div>
            </div>
            <div class="pills" role="group" aria-label="Entries per category presets">
              {batchPresets.map((n) => (
                <button
                  type="button"
                  class="pill"
                  aria-pressed={!perCatError && effectivePerCat === n}
                  onClick={() => {
                    setPerCatText(String(n))
                    patch({ perCategory: n })
                  }}
                >
                  {n}
                </button>
              ))}
            </div>
            {perCatError ? (
              <p class="warning" role="alert">
                Choose an integer from 1 to 100 entries per category.
              </p>
            ) : (
              estWaves > 1 && (
                <p class="hint">
                  {total.toLocaleString()} entries total · about {estWaves} waves. Stop anytime to keep
                  completed waves.
                </p>
              )
            )}
          </div>

          <div>
            <div class="row two-col">
              <label class="grow">
                Tokens per entry
                <input
                  id="entry-tokens"
                  type="number"
                  min={60}
                  max={2000}
                  step={1}
                  value={entryTokensText}
                  aria-invalid={entryTokError}
                  onInput={(e) => {
                    const raw = e.currentTarget.value
                    setEntryTokensText(raw)
                    const n = Number(raw.trim())
                    if (Number.isInteger(n) && n >= 60 && n <= 2000) {
                      patch({ entryTokens: n })
                      persistAuthor({ entryTokens: n }, true)
                    }
                  }}
                />
              </label>
              <label class="grow">
                Length enforcement
                <select
                  value={b.lengthMode}
                  onChange={(e) => {
                    const val = e.currentTarget.value as LengthMode
                    patch({ lengthMode: val })
                    persistAuthor({ lengthMode: val }, true)
                  }}
                >
                  {lengthModes.map((mode) => (
                    <option value={mode}>{lengthModeLabels[mode]}</option>
                  ))}
                </select>
              </label>
            </div>
            <div class="pills length-presets" role="group" aria-label="Target tokens per entry presets">
              {entryLengthPresets.map((opt) => (
                <button
                  type="button"
                  class="pill"
                  aria-pressed={!entryTokError && effectiveEntryTok === opt.value}
                  onClick={() => {
                    setEntryTokensText(String(opt.value))
                    patch({ entryTokens: opt.value })
                    persistAuthor({ entryTokens: opt.value }, true)
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {entryTokError ? (
              <p class="warning" role="alert">
                Target tokens per entry must be an integer from 60 to 2,000.
              </p>
            ) : (
              <p class="hint">
                {b.lengthMode === 'enforce'
                  ? b.moment === 'capture'
                    ? `Keeps captured entries within ${band.max} tokens without padding brief canon facts.`
                    : `Targets ${band.min}–${band.max} tokens per entry using Lumiverse’s tokenizer, refining entries that fall outside the band.`
                  : b.lengthMode === 'ceiling'
                    ? `Trims entries that exceed ${band.target} tokens.`
                    : 'Aim for the target without padding shorter entries.'}
              </p>
            )}
          </div>

          <Row
            title="Include new entries in future generation"
            checked={b.newInGeneration}
            change={(newInGeneration) => {
              patch({ newInGeneration })
              persistAuthor({ newInGeneration }, true)
            }}
          />
        </section>

        <Disclosure icon="context" title="Story context" note={sources.join(' · ') || 'Optional sources off'}>
          <Row
            title="Include existing world lore"
            description={
              data.world.entries.length
                ? `${includedCount} of ${data.world.entries.length} entries marked for generation (up to ${b.loreTokens.toLocaleString()} tokens)`
                : `Send saved entries marked for generation (up to ${b.loreTokens.toLocaleString()} tokens)`
            }
            checked={b.includeLore}
            change={(includeLore) => {
              patch({ includeLore })
              persistAuthor({ includeLore }, true)
            }}
          />
          <Row
            title="Recent chat"
            description={`Up to ${b.contextTurns} visible turns (${b.turnTokens.toLocaleString()} tokens each)`}
            checked={b.recent}
            change={(recent) => {
              patch({ recent })
              persistAuthor({ recent }, true)
            }}
          />
          <Row
            title="Main character card"
            description={`Name, description, personality and scenario (up to ${b.cardTokens.toLocaleString()} tokens)`}
            checked={b.character}
            change={(character) => {
              patch({ character })
              persistAuthor({ character }, true)
            }}
          />
          <Row
            title="Card greeting, examples & tags"
            description={`First & alternate greetings, example dialogue, creator notes and tags (up to ${b.cardExtrasTokens.toLocaleString()} tokens)`}
            checked={b.cardExtras}
            change={(cardExtras) => {
              patch({ cardExtras })
              persistAuthor({ cardExtras }, true)
            }}
          />
          <Row
            title="Lumiverse World Books"
            description={`Character-attached and globally active lorebooks (up to ${b.worldBookTokens.toLocaleString()} tokens)`}
            checked={b.worldBooks}
            change={(worldBooks) => {
              patch({ worldBooks })
              persistAuthor({ worldBooks }, true)
            }}
          />
        </Disclosure>
        <Disclosure
          icon="tune"
          title="Token & context limits"
          note={
            tokenError
              ? 'Check max output tokens'
              : b.maxTokens
                ? `${b.maxTokens.toLocaleString()} output tokens per wave`
                : 'Automatic output budget'
          }
        >
          <div>
            <label for="max-tokens">Max output tokens per wave</label>
            <div class="pills" role="group" aria-label="Max output token presets">
              {tokenPresets.map((opt) => (
                <button
                  type="button"
                  class="pill"
                  aria-pressed={!tokenError && b.maxTokens === opt.value}
                  onClick={() => {
                    setMaxTokensText(String(opt.value))
                    patch({ maxTokens: opt.value })
                    persistAuthor({ maxTokens: opt.value }, true)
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
              step={1}
              value={maxTokensText}
              aria-invalid={tokenError}
              onInput={(e) => {
                const raw = e.currentTarget.value
                setMaxTokensText(raw)
                if (raw.trim() === '') {
                  patch({ maxTokens: 0 })
                  persistAuthor({ maxTokens: 0 }, true)
                  return
                }
                const n = Number(raw.trim())
                if (Number.isInteger(n) && (n === 0 || (n >= 256 && n <= 65536))) {
                  patch({ maxTokens: n })
                  persistAuthor({ maxTokens: n }, true)
                }
              }}
              onBlur={() => {
                if (maxTokensText.trim() === '') setMaxTokensText('0')
              }}
            />
            {tokenError ? (
              <p class="warning" role="alert">
                Use 0 (Auto) or an integer from 256 to 65,536.
              </p>
            ) : (
              <p class="hint">
                0 = Auto, based on entry length and thinking effort. Or enter 256–65,536 tokens.
              </p>
            )}
          </div>
          <div class="limits-grid">
            {(
              [
                ['contextTurns', 'Recent turns (1–40)', 1, 40],
                ['turnTokens', 'Tokens per turn', 50, 4000],
                ['loreTokens', 'Lore budget (tokens)', 0, 32000],
                ['cardTokens', 'Card budget (tokens)', 125, 8000],
                ['cardExtrasTokens', 'Card extras (tokens)', 125, 8000],
                ['worldBookTokens', 'World Books (tokens)', 0, 32000],
              ] as const
            ).map(([key, labelText, min, max]) => (
              <label key={key}>
                {labelText}
                <input
                  type="number"
                  min={min}
                  max={max}
                  step={1}
                  value={limitText[key]}
                  onInput={(e) => {
                    const raw = e.currentTarget.value
                    setLimitText((prev) => ({ ...prev, [key]: raw }))
                    const n = Number(raw.trim())
                    if (raw.trim() !== '' && Number.isInteger(n) && n >= min && n <= max) {
                      patch({ [key]: n } as Partial<Brief>)
                      persistAuthor({ [key]: n } as Partial<Author>, true)
                    }
                  }}
                  onBlur={(e) => {
                    const next = clampInt(e.currentTarget.value, b[key], min, max)
                    setLimitText((prev) => ({ ...prev, [key]: String(next) }))
                    patch({ [key]: next } as Partial<Brief>)
                    persistAuthor({ [key]: next } as Partial<Author>, true)
                  }}
                />
              </label>
            ))}
          </div>
        </Disclosure>
        <Disclosure
          icon="edit"
          title="Writing preset & rules"
          note={`${b.customPreset.trim() ? 'Custom' : 'Built-in'} preset · ${ruleSummary}`}
        >
          <p class="hint">
            Click any variable to insert it into your preset. Lumiverse macros like <code>{'{{char}}'}</code>{' '}
            and <code>{'{{user}}'}</code> also resolve automatically. Any omitted directive is appended for
            you.
          </p>
          <div class="pills" role="group" aria-label="Insert prompt variable">
            {availableMacros.map((macro) => (
              <button type="button" class="pill macro-pill" onClick={() => insertMacro(macro)}>
                {macro}
              </button>
            ))}
          </div>
          <textarea
            ref={presetAreaRef}
            aria-label="Custom writing preset"
            rows={7}
            maxLength={10000}
            value={presetDraft}
            onInput={(e) => {
              const val = e.currentTarget.value
              const customPreset = val.trim() === preset.trim() ? '' : val
              setPresetDraft(val)
              patch({ customPreset })
              persistMeta({ customPreset }, true)
            }}
            onBlur={flushMeta}
          />
          <div class="row">
            <span class="hint grow">
              {b.customPreset.trim()
                ? 'Using custom preset for this chat.'
                : 'Using built-in living-history preset.'}
            </span>
            {presetDraft.trim() !== preset.trim() && (
              <button
                type="button"
                class="link"
                onClick={() => {
                  setPresetDraft(preset)
                  patch({ customPreset: '' })
                  persistMeta({ customPreset: '' })
                }}
              >
                Reset to default
              </button>
            )}
          </div>

          <div class="stack rules-box">
            <div class="row">
              <b class="grow">Prompt find / replace rules</b>
              <button type="button" class="link" disabled={b.presetRules.length >= 12} onClick={addRule}>
                + Add rule
              </button>
            </div>
            {b.presetRules.map((rule) => (
              <div class="rule-row" key={rule.id}>
                <div class="row">
                  <input
                    aria-label="Find pattern"
                    aria-invalid={invalidRule === rule}
                    maxLength={240}
                    placeholder={rule.isRegex ? 'Regex pattern…' : 'Text or host {{macro}} to find…'}
                    value={rule.find}
                    onInput={(e) => updateRule(rule.id, { find: e.currentTarget.value })}
                    onBlur={flushMeta}
                  />
                  <input
                    aria-label="Replacement text"
                    maxLength={1600}
                    placeholder="Replace with…"
                    value={rule.replace}
                    onInput={(e) => updateRule(rule.id, { replace: e.currentTarget.value })}
                    onBlur={flushMeta}
                  />
                </div>
                <div class="row rule-meta">
                  <button
                    type="button"
                    class="pill"
                    aria-pressed={rule.isRegex}
                    onClick={() => updateRule(rule.id, { isRegex: !rule.isRegex })}
                  >
                    Regex
                  </button>
                  <button
                    type="button"
                    class="pill"
                    aria-label="Enable prompt rule"
                    aria-pressed={rule.enabled}
                    onClick={() => updateRule(rule.id, { enabled: !rule.enabled })}
                  >
                    Active
                  </button>
                  <span class="grow" />
                  <IconButton name="trash" title="Remove rule" click={() => removeRule(rule.id)} />
                </div>
              </div>
            ))}
            {invalidRule && (
              <p class="warning" role="alert">
                Invalid or unsafe regex pattern: {invalidRule.find}
              </p>
            )}
          </div>

          <p class="prose">
            {direction[b.moment]}
            {'\n'}
            {freedom[b.freedom]}
            {'\n'}
            {buildLengthDirective(effectiveEntryTok, b.lengthMode, b.moment)}
          </p>
        </Disclosure>
      </fieldset>
      <footer>
        {busy ? (
          <div class="stack progress-footer">
            <div class="row">
              <b role="status" class="grow">
                {progress
                  ? progress.phase === 'refining'
                    ? `Refining token length · wave ${progress.wave} of ${progress.waves}`
                    : `Weaving tapestry · ${progress.completed} / ${progress.total} entries (wave ${progress.wave} of ${progress.waves})`
                  : 'Writing living history…'}
              </b>
              <button type="button" class="secondary" onClick={cancel}>
                Stop
              </button>
            </div>
            {progress && progress.waves > 1 && (
              <div
                class="progress-track"
                role="progressbar"
                aria-label="Lore generation progress"
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div class="progress-fill" style={{ width: `${Math.max(4, pct)}%` }} />
              </div>
            )}
          </div>
        ) : (
          <>
            {!review ? (
              <p class="hint">
                {b.categories.length === categories.length
                  ? 'All categories'
                  : b.categories.map((c) => names[c]).join(' + ')}{' '}
                · {b.lengthMode === 'ceiling' ? 'Up to ' : '~'}
                {effectiveEntryTok.toLocaleString()} tokens per entry
                {estWaves > 1 ? ` · ~${estWaves} waves` : ''}
              </p>
            ) : !profiles && !issue ? (
              <p class="hint" role="status">
                Loading connections…
              </p>
            ) : (
              <button
                type="button"
                class="link full review"
                onClick={(e) => reviewField(e.currentTarget.form)}
              >
                {review} <Icon name="right" size={14} />
              </button>
            )}
            <button class="primary full" disabled={!!review}>
              <Icon name="magic" /> Generate {total.toLocaleString()} {total === 1 ? 'entry' : 'entries'}
            </button>
          </>
        )}
      </footer>
    </form>
  )
}
