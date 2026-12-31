import type { CharacterDTO, LlmMessageDTO } from 'lumiverse-spindle-types'
import {
  categories,
  type Author,
  type Brief,
  type Category,
  type Draft,
  type Entry,
  type LengthMode,
  type PresetRule,
  type ReasoningMode,
  type World,
} from './world'
import type { Moment, Turn } from './moments'
import { direction, freedom, lengthBlueprint, preset } from './preset'
import { recall } from './recall'
import { estimateTokens, tailToTokens, truncateToTokens } from './tokens'

export type ExternalBookEntry = {
  book: string
  title: string
  text: string
  keywords: string[]
  constant: boolean
}

export type CategoryCounts = Partial<Record<Category, number>>
export type WavePlan = { counts: CategoryCounts; total: number }

export const availableMacros = [
  '{{target_tokens}}',
  '{{min_tokens}}',
  '{{max_tokens}}',
  '{{length_mode}}',
  '{{length_directive}}',
  '{{length_blueprint}}',
  '{{moment_directive}}',
  '{{freedom_directive}}',
  '{{world_tone}}',
  '{{anchor_directive}}',
  '{{categories}}',
  '{{entry_count}}',
] as const

export function reasoningReserve(effort: string | undefined): number {
  switch (effort) {
    case 'max':
      return 32768
    case 'xhigh':
      return 24576
    case 'high':
      return 16384
    case 'medium':
      return 8192
    case 'low':
      return 4096
    case 'off':
      return 0
    default:
      return 6144
  }
}

export function computeWaveSize(
  opts: { entryTokens: number; maxTokens: number; reasoning: ReasoningMode },
  resolvedEffort?: string,
): number {
  const effort = resolvedEffort ?? (opts.reasoning === 'inherit' ? undefined : opts.reasoning)
  const heavy = effort === 'high' || effort === 'xhigh' || effort === 'max'
  let qualityCap = opts.entryTokens <= 160 ? 9 : opts.entryTokens <= 350 ? 6 : opts.entryTokens <= 700 ? 4 : 2
  if (heavy) qualityCap = Math.max(1, Math.min(qualityCap, opts.entryTokens <= 350 ? 6 : 3))

  const perEntryEst = Math.ceil(opts.entryTokens * 1.35) + 140
  if (opts.maxTokens > 0) {
    const reserve =
      effort === 'off' ? 0 : Math.min(Math.floor(opts.maxTokens * 0.45), reasoningReserve(effort))
    const usable = Math.max(perEntryEst, opts.maxTokens - reserve - 512)
    const budgetCap = Math.max(1, Math.floor(usable / perEntryEst))
    return Math.max(1, Math.min(qualityCap, budgetCap))
  }
  return qualityCap
}

export function lengthBand(targetTokens: number, mode: LengthMode) {
  const min =
    mode === 'enforce'
      ? Math.max(40, Math.round(targetTokens * 0.8))
      : Math.max(40, Math.round(targetTokens * 0.6))
  const max = mode === 'ceiling' ? targetTokens : Math.round(targetTokens * 1.18)
  return { target: targetTokens, min, max }
}

export function buildLengthDirective(
  targetTokens: number,
  mode: LengthMode,
  moment: Moment,
  includeBlueprint = true,
): string {
  const { min, max } = lengthBand(targetTokens, mode)
  const bp = includeBlueprint
    ? `\nDepth blueprint: ${lengthBlueprint(targetTokens, moment === 'capture')}`
    : ''
  if (mode === 'enforce') {
    if (moment === 'capture') {
      return `Entry length (Target band up to ${max} tokens; aiming around ${targetTokens} tokens): Keep each entry within ${max} tokens, grounded strictly in the recent conversation without inventing unstated facts.${bp}`
    }
    return `Entry length (Enforced target band: ${min}–${max} tokens per entry, aiming for ~${targetTokens} tokens): Each entry's "text" field MUST land solidly within ${min}–${max} tokens. Do not compress into a short blurb, and do not pad with empty adjectives or repetition—reach this depth through concrete history, motives, customs, and ties to canon.${bp}`
  }
  if (mode === 'ceiling') {
    return `Entry length (Hard ceiling: strictly at most ${targetTokens} tokens per entry): Keep every entry's "text" field concise and strictly under ${targetTokens} tokens while remaining vivid and self-contained.${bp}`
  }
  return `Entry length (Soft target: around / up to ~${targetTokens} tokens per entry, generally within ${max} tokens): Treat ${targetTokens} tokens as a richness budget rather than a rigid quota—develop concrete history, motives, lived details, and canon links to match this depth, and stop naturally once the entry feels complete.${bp}`
}

const MACRO_RE = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi

export function applyPresetTemplate(
  basePrompt: string,
  vars: Record<string, string>,
  rules: PresetRule[],
): { text: string; used: Set<string> } {
  const used = new Set<string>()
  let text = basePrompt.replace(MACRO_RE, (full, rawKey: string) => {
    const key = rawKey.toLowerCase()
    if (!Object.hasOwn(vars, key)) return full
    used.add(key)
    return vars[key]
  })
  for (const rule of rules) {
    if (!rule.enabled || !rule.find) continue
    const ruleUsed = new Set<string>()
    const replacement = rule.replace.replace(MACRO_RE, (full, rawKey: string) => {
      const key = rawKey.toLowerCase()
      if (!Object.hasOwn(vars, key)) return full
      ruleUsed.add(key)
      return rule.isRegex ? vars[key].replace(/\$/g, '$$$$') : vars[key]
    })
    let next = text
    if (rule.isRegex) {
      try {
        const flags = typeof rule.flags === 'string' ? rule.flags : 'g'
        next = text.replace(new RegExp(rule.find, flags), replacement)
      } catch {
        // Invalid regex already guarded at validation; ignore defensively.
      }
    } else {
      next = text.split(rule.find).join(replacement)
    }
    if (next !== text) {
      text = next
      for (const k of ruleUsed) used.add(k)
    }
  }
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), used }
}

function sliceCard(card: CharacterDTO, budgetTokens: number) {
  const d = Math.max(40, Math.floor(budgetTokens * 0.5))
  const s = Math.max(40, Math.floor(budgetTokens * 0.3))
  const p = Math.max(25, budgetTokens - d - s)
  return {
    name: card.name,
    description: truncateToTokens(card.description || '', d),
    personality: truncateToTokens(card.personality || '', p),
    scenario: truncateToTokens(card.scenario || '', s),
  }
}

function sliceCardExtras(card: CharacterDTO, budgetTokens: number) {
  let remaining = budgetTokens
  const take = (raw: string | undefined, cap: number): string | undefined => {
    const clean = (raw || '').trim()
    if (!clean || remaining <= 0) return undefined
    const out = truncateToTokens(clean, Math.min(cap, remaining))
    remaining -= estimateTokens(out)
    return out || undefined
  }
  const firstGreeting = take(card.first_mes, Math.floor(budgetTokens * 0.4))
  const exampleDialogue = take(card.mes_example, Math.floor(budgetTokens * 0.35))
  const creatorNotes = take(card.creator_notes, Math.floor(budgetTokens * 0.25))
  const alternateGreetings: string[] = []
  for (const g of card.alternate_greetings ?? []) {
    const item = take(g, Math.floor(budgetTokens * 0.25))
    if (item) alternateGreetings.push(item)
    if (alternateGreetings.length >= 3 || remaining <= 30) break
  }
  const tags = (card.tags ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20)
  const out: Record<string, unknown> = {}
  if (firstGreeting) out.firstGreeting = firstGreeting
  if (exampleDialogue) out.exampleDialogue = exampleDialogue
  if (alternateGreetings.length) out.alternateGreetings = alternateGreetings
  if (creatorNotes) out.creatorNotes = creatorNotes
  if (tags.length) out.tags = tags
  return Object.keys(out).length ? out : undefined
}

function collectLore(world: World, a: Author, signals: string[], excludeId?: string, seedId?: string) {
  if (!a.includeLore || a.loreTokens <= 0) return []
  const priority = new Set(
    recall({ ...world, prefs: { ...world.prefs, inject: true } }, signals).map((m) => m.id),
  )
  const canon = world.entries
    .filter((e) => e.inGeneration && e.id !== excludeId && e.id !== seedId)
    .sort((x, y) => Number(priority.has(y.id)) - Number(priority.has(x.id)))
  const records = []
  let remaining = a.loreTokens
  for (const { title, text, category, era, tokens } of canon) {
    const cost = estimateTokens(title) + (tokens ?? estimateTokens(text)) + 6
    if (cost > remaining) continue
    records.push({ title, text, category, ...(era ? { era } : {}) })
    remaining -= cost
  }
  return records
}

function collectAvoidTitles(
  entries: Entry[],
  activeCategories: Category[],
  currentBatch?: string,
  maxTokens = 4500,
) {
  const active = new Set(activeCategories)
  const byCat: Partial<Record<Category, string[]>> = {}
  let remaining = maxTokens
  for (const e of entries) {
    if (!active.has(e.category)) continue
    if (!e.inGeneration && (!currentBatch || e.batch !== currentBatch)) continue
    const cost = estimateTokens(e.title) + 2
    if (cost > remaining) continue
    ;(byCat[e.category] ??= []).push(e.title)
    remaining -= cost
  }
  return Object.keys(byCat).length ? byCat : undefined
}

function collectWorldBooks(entries: ExternalBookEntry[] | undefined, a: Author, signals: string[]) {
  if (!a.worldBooks || a.worldBookTokens <= 0 || !entries?.length) return []
  const haystack = ` ${signals
    .join(' ')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')} `
  const score = (e: ExternalBookEntry) => {
    if (e.constant) return 2
    const keys = [e.title, ...e.keywords]
      .map((k) =>
        k
          .normalize('NFKC')
          .toLowerCase()
          .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
          .trim(),
      )
      .filter((k) => k.length >= 2)
    return keys.some((k) => haystack.includes(` ${k} `)) ? 1 : 0
  }
  const ordered = [...entries].sort((x, y) => score(y) - score(x))
  const out = []
  let remaining = a.worldBookTokens
  for (const e of ordered) {
    const cost = estimateTokens(e.title) + estimateTokens(e.text) + 6
    if (cost > remaining) continue
    out.push({
      ...(e.book ? { book: e.book } : {}),
      ...(e.title ? { title: e.title } : {}),
      text: e.text,
    })
    remaining -= cost
  }
  return out
}

export function planNextWave(
  remaining: Record<Category, number>,
  order: Category[],
  maxEntries: number,
): WavePlan | null {
  const active = order.filter((c) => (remaining[c] ?? 0) > 0)
  if (!active.length) return null
  const counts: CategoryCounts = {}
  let total = 0
  if (maxEntries >= active.length) {
    const base = Math.floor(maxEntries / active.length)
    for (const c of active) {
      const take = Math.min(remaining[c], base)
      if (take > 0) {
        counts[c] = take
        total += take
      }
    }
    let spare = maxEntries - total
    while (spare > 0) {
      let progressed = false
      for (const c of active) {
        const cur = counts[c] ?? 0
        if (spare > 0 && cur < remaining[c]) {
          counts[c] = cur + 1
          total++
          spare--
          progressed = true
        }
      }
      if (!progressed) break
    }
  } else {
    const byNeed = [...active].sort((a, b) => remaining[b] - remaining[a])
    for (let i = 0; i < maxEntries && i < byNeed.length; i++) {
      counts[byNeed[i]] = 1
      total++
    }
  }
  return { counts, total }
}

export function generationMessages(
  world: World,
  b: Brief,
  turns: Turn[],
  card?: CharacterDTO | null,
  worldBookEntries?: ExternalBookEntry[],
  waveCounts?: CategoryCounts,
  waveMeta?: { wave: number; waves: number; batch?: string },
): LlmMessageDTO[] {
  const activeCounts: CategoryCounts =
    waveCounts ?? Object.fromEntries(b.categories.map((c) => [c, b.perCategory]))
  const activeCats = categories.filter((c) => (activeCounts[c] ?? 0) > 0)
  const totalCount = activeCats.reduce((sum, c) => sum + (activeCounts[c] ?? 0), 0)

  const context = b.recent
    ? turns
        .filter((t) => !t.hidden && t.role !== 'system')
        .slice(-b.contextTurns)
        .map((t) => ({ speaker: t.role, text: tailToTokens(t.content, b.turnTokens) }))
    : []
  const character = b.character && card ? sliceCard(card, b.cardTokens) : undefined
  const characterExtras = b.cardExtras && card ? sliceCardExtras(card, b.cardExtrasTokens) : undefined
  const seed = b.seedId ? world.entries.find((e) => e.id === b.seedId) : undefined
  const signals = [...context.map((t) => t.text), b.focus, seed?.title ?? '', seed?.text ?? ''].filter(
    Boolean,
  )
  const records = collectLore(world, b, signals, undefined, seed?.id)
  const worldBookLore = collectWorldBooks(worldBookEntries, b, signals)
  const avoidTitles = collectAvoidTitles(world.entries, activeCats, waveMeta?.batch)

  const band = lengthBand(b.entryTokens, b.lengthMode)
  const lengthDir = buildLengthDirective(b.entryTokens, b.lengthMode, b.moment)
  const blueprint = lengthBlueprint(b.entryTokens, b.moment === 'capture')
  const toneBlock = b.tone.trim() ? `World tone & lens: ${b.tone.trim()}` : ''
  const anchorDir = seed
    ? `Anchor entry: Build directly around "${seed.title}" (${seed.category}). Interweave every new entry with its consequences, relationships, rivals, or origins.`
    : ''

  const vars: Record<string, string> = {
    target_tokens: String(band.target),
    min_tokens: String(band.min),
    max_tokens: String(band.max),
    length_mode: b.lengthMode,
    length_directive: lengthDir,
    length_blueprint: blueprint,
    moment_directive: direction[b.moment],
    freedom_directive: freedom[b.freedom],
    world_tone: b.tone.trim(),
    anchor_directive: anchorDir,
    categories: activeCats.join(', '),
    per_category: activeCats.every((c) => activeCounts[c] === activeCounts[activeCats[0]])
      ? String(activeCounts[activeCats[0]])
      : activeCats.map((c) => `${activeCounts[c]} ${c}`).join(', '),
    entry_count: String(totalCount),
  }
  const { text: resolvedBase, used } = applyPresetTemplate(
    b.customPreset.trim() || preset,
    vars,
    b.presetRules ?? [],
  )

  const addenda: string[] = []
  if (!used.has('moment_directive')) addenda.push(direction[b.moment])
  if (!used.has('freedom_directive')) addenda.push(freedom[b.freedom])
  if (toneBlock && !used.has('world_tone')) addenda.push(toneBlock)
  if (anchorDir && !used.has('anchor_directive')) addenda.push(anchorDir)
  const userPlacedLength =
    used.has('length_directive') ||
    used.has('target_tokens') ||
    used.has('min_tokens') ||
    used.has('max_tokens')
  if (!userPlacedLength)
    addenda.push(buildLengthDirective(b.entryTokens, b.lengthMode, b.moment, !used.has('length_blueprint')))

  const countSpec = activeCats.every((c) => activeCounts[c] === activeCounts[activeCats[0]])
    ? `Write exactly ${activeCounts[activeCats[0]]} new ${activeCounts[activeCats[0]] === 1 ? 'entry' : 'entries'} for EACH of these categories only: ${activeCats.join(', ')} (${totalCount} total).`
    : `Write exactly ${totalCount} new entries with these exact per-category counts: ${activeCats.map((c) => `${activeCounts[c]} ${c}`).join(', ')}.`

  const waveNote =
    waveMeta && waveMeta.waves > 1
      ? ` This is wave ${waveMeta.wave} of ${waveMeta.waves} in a larger tapestry—introduce fresh, distinct subjects that weave naturally into established lore without repeating any title in avoidTitles.`
      : ''

  const output = `${countSpec}${waveNote} Use these exact lowercase category keys. Each entry needs a unique title, substantive lore matching the token length target above, and 2–5 specific activation keywords or short phrases. Never reuse any title in avoidTitles. Include a name, alias or place from the current scene as a keyword where relevant. Avoid generic triggers. Use the language of the story unless the brief requests otherwise.
Return one valid JSON object only. Schema: {"entries":[{"category":"${activeCats[0]}","title":"Distinctive title","text":"Finished lore matching the requested token depth.","keywords":["name","place"]}]}`

  const systemParts = [resolvedBase, addenda.join('\n'), output].filter(Boolean)
  return [
    { role: 'system', content: systemParts.join('\n\n') },
    {
      role: 'user',
      content: JSON.stringify({
        brief: b.focus,
        interval: b.elapsed || undefined,
        anchorEntry: seed
          ? { category: seed.category, title: seed.title, text: seed.text, keywords: seed.keywords }
          : undefined,
        character,
        characterExtras,
        worldBookLore: worldBookLore.length ? worldBookLore : undefined,
        establishedLore: records,
        avoidTitles,
        recentTurns: context,
      }),
    },
  ]
}

export function rerollMessages(
  world: World,
  target: Entry,
  a: Author,
  turns: Turn[],
  card?: CharacterDTO | null,
  worldBookEntries?: ExternalBookEntry[],
): LlmMessageDTO[] {
  const context = a.recent
    ? turns
        .filter((t) => !t.hidden && t.role !== 'system')
        .slice(-a.contextTurns)
        .map((t) => ({ speaker: t.role, text: tailToTokens(t.content, a.turnTokens) }))
    : []
  const character = a.character && card ? sliceCard(card, a.cardTokens) : undefined
  const characterExtras = a.cardExtras && card ? sliceCardExtras(card, a.cardExtrasTokens) : undefined
  const signals = [...context.map((t) => t.text), target.title, target.text].filter(Boolean)
  const records = collectLore(world, a, signals, target.id)
  const worldBookLore = collectWorldBooks(worldBookEntries, a, signals)
  const band = lengthBand(a.entryTokens, a.lengthMode)
  const lengthDir = buildLengthDirective(a.entryTokens, a.lengthMode, 'scene')
  const blueprint = lengthBlueprint(a.entryTokens, false)
  const toneBlock = world.tone.trim() ? `World tone & lens: ${world.tone.trim()}` : ''
  const vars: Record<string, string> = {
    target_tokens: String(band.target),
    min_tokens: String(band.min),
    max_tokens: String(band.max),
    length_mode: a.lengthMode,
    length_directive: lengthDir,
    length_blueprint: blueprint,
    moment_directive: direction.scene,
    freedom_directive: freedom[a.freedom],
    world_tone: world.tone.trim(),
    anchor_directive: '',
    categories: target.category,
    per_category: '1',
    entry_count: '1',
  }
  const { text: resolvedBase, used } = applyPresetTemplate(
    world.customPreset.trim() || preset,
    vars,
    world.presetRules ?? [],
  )
  const addenda: string[] = []
  if (!used.has('moment_directive')) addenda.push(direction.scene)
  if (!used.has('freedom_directive')) addenda.push(freedom[a.freedom])
  if (toneBlock && !used.has('world_tone')) addenda.push(toneBlock)
  if (
    !used.has('length_directive') &&
    !used.has('target_tokens') &&
    !used.has('min_tokens') &&
    !used.has('max_tokens')
  ) {
    addenda.push(buildLengthDirective(a.entryTokens, a.lengthMode, 'scene', !used.has('length_blueprint')))
  }
  const output = `Write exactly 1 fresh replacement entry for the category "${target.category}" to replace the previous draft shown in replacedDraft. Offer a distinct angle, fresher detail, or tighter connection to the world—do not repeat the previous title or wording. Give it a unique title, substantive lore matching the token length target above, and 2–5 specific activation keywords.
Return one valid JSON object only: {"entries":[{"category":"${target.category}","title":"Distinctive title","text":"Finished lore matching the requested token depth.","keywords":["name","place"]}]}`
  return [
    { role: 'system', content: [resolvedBase, addenda.join('\n'), output].filter(Boolean).join('\n\n') },
    {
      role: 'user',
      content: JSON.stringify({
        replacedDraft: { category: target.category, title: target.title, text: target.text },
        character,
        characterExtras,
        worldBookLore: worldBookLore.length ? worldBookLore : undefined,
        establishedLore: records,
        recentTurns: context,
      }),
    },
  ]
}

export function lengthRepairMessages(
  offenders: Array<{ entry: Draft; measuredTokens: number; action: 'expand' | 'trim' }>,
  targetTokens: number,
  mode: LengthMode,
  moment: Moment,
): LlmMessageDTO[] {
  const { min, max } = lengthBand(targetTokens, mode)
  const blueprint = lengthBlueprint(targetTokens, moment === 'capture')
  const goal =
    mode === 'ceiling'
      ? `Every revised entry's "text" field MUST be strictly at most ${targetTokens} tokens.`
      : moment === 'capture'
        ? `Every revised entry's "text" field MUST be at most ${max} tokens while staying strictly faithful to facts from the recent conversation.`
        : `Every revised entry's "text" field MUST land within ${min}–${max} tokens (aiming for ~${targetTokens} tokens).`
  return [
    {
      role: 'system',
      content: `Revise ONLY the provided worldbuilding entries to meet the required token length while keeping each entry's exact "category", "title", and "keywords" unchanged.\n${goal}\nFor entries marked "expand", deepen concrete history, motives, material customs, lived details, and connections to the world—never pad with empty filler or repetition.\nFor entries marked "trim", tighten prose cleanly without losing core facts, names, or story hooks.\nDepth blueprint: ${blueprint}\nReturn one valid JSON object only with the exact same number of entries in the same order: {"entries":[{"category":"...","title":"...","text":"...","keywords":["..."]}]}`,
    },
    {
      role: 'user',
      content: JSON.stringify({
        entriesToRevise: offenders.map(({ entry, measuredTokens, action }) => ({
          action,
          measuredTokens,
          targetTokens,
          entry: {
            category: entry.category,
            title: entry.title,
            text: entry.text,
            keywords: entry.keywords,
          },
        })),
      }),
    },
  ]
}
