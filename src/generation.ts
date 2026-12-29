import type { CharacterDTO, LlmMessageDTO } from 'lumiverse-spindle-types'
import type { Author, Brief, Entry, World } from './world'
import type { Turn } from './moments'
import { direction, preset, freedom } from './preset'
import { recall } from './recall'

export type ExternalBookEntry = {
  book: string
  title: string
  text: string
  keywords: string[]
  constant: boolean
}

function sliceCard(card: CharacterDTO, budget: number) {
  const d = Math.max(150, Math.floor(budget * 0.5))
  const s = Math.max(150, Math.floor(budget * 0.3))
  const p = Math.max(100, budget - d - s)
  return {
    name: card.name,
    description: (card.description || '').slice(0, d),
    personality: (card.personality || '').slice(0, p),
    scenario: (card.scenario || '').slice(0, s),
  }
}

function sliceCardExtras(card: CharacterDTO, budget: number) {
  let remaining = budget
  const take = (raw: string | undefined, cap: number): string | undefined => {
    const clean = (raw || '').trim()
    if (!clean || remaining <= 0) return undefined
    const out = clean.slice(0, Math.min(cap, remaining))
    remaining -= out.length
    return out
  }
  const firstGreeting = take(card.first_mes, Math.floor(budget * 0.4))
  const exampleDialogue = take(card.mes_example, Math.floor(budget * 0.35))
  const creatorNotes = take(card.creator_notes, Math.floor(budget * 0.25))
  const alternateGreetings: string[] = []
  for (const g of card.alternate_greetings ?? []) {
    const item = take(g, Math.floor(budget * 0.25))
    if (item) alternateGreetings.push(item)
    if (alternateGreetings.length >= 3 || remaining <= 120) break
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
  if (!a.includeLore || a.loreBudget <= 0) return []
  const priority = new Set(
    recall({ ...world, prefs: { ...world.prefs, inject: true } }, signals).map((m) => m.id),
  )
  const canon = world.entries
    .filter((e) => e.inGeneration && e.id !== excludeId && e.id !== seedId)
    .sort((x, y) => Number(priority.has(y.id)) - Number(priority.has(x.id)))
  const records = []
  let remaining = a.loreBudget
  for (const { title, text, category, era } of canon) {
    if (title.length + text.length > remaining) continue
    records.push({ title, text, category, ...(era ? { era } : {}) })
    remaining -= title.length + text.length
  }
  return records
}

function collectWorldBooks(entries: ExternalBookEntry[] | undefined, a: Author, signals: string[]) {
  if (!a.worldBooks || a.worldBookBudget <= 0 || !entries?.length) return []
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
  let remaining = a.worldBookBudget
  for (const e of ordered) {
    const cost = e.title.length + e.text.length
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

export function generationMessages(
  world: World,
  b: Brief,
  turns: Turn[],
  card?: CharacterDTO | null,
  worldBookEntries?: ExternalBookEntry[],
): LlmMessageDTO[] {
  const context = b.recent
    ? turns
        .filter((t) => !t.hidden && t.role !== 'system')
        .slice(-b.contextTurns)
        .map((t) => ({ speaker: t.role, text: t.content.slice(-b.turnChars) }))
    : []
  const character = b.character && card ? sliceCard(card, b.cardChars) : undefined
  const characterExtras = b.cardExtras && card ? sliceCardExtras(card, b.cardExtrasChars) : undefined
  const seed = b.seedId ? world.entries.find((e) => e.id === b.seedId) : undefined
  const signals = [...context.map((t) => t.text), b.focus, seed?.title ?? '', seed?.text ?? ''].filter(
    Boolean,
  )
  const records = collectLore(world, b, signals, undefined, seed?.id)
  const worldBookLore = collectWorldBooks(worldBookEntries, b, signals)
  const basePrompt = b.customPreset.trim() || preset
  const toneBlock = b.tone.trim() ? `\nWorld tone & lens: ${b.tone.trim()}` : ''
  const seedBlock = seed
    ? `\nAnchor entry: Build directly around "${seed.title}" (${seed.category}). Interweave every new entry with its consequences, relationships, rivals, or origins.`
    : ''
  const output = `Write exactly ${b.perCategory} new ${b.perCategory === 1 ? 'entry' : 'entries'} for EACH of these categories only: ${b.categories.join(', ')} (${b.categories.length * b.perCategory} total). Use these exact lowercase category keys. Each entry needs a unique title, 2–4 concise sentences of lore (under 100 words), and 2–5 specific activation keywords or short phrases. Include a name, alias or place from the current scene as a keyword where relevant. Avoid generic triggers. Use the language of the story unless the brief requests otherwise.
Return one valid JSON object only. Schema example (replace all example values): {"entries":[{"category":"${b.categories[0]}","title":"Distinctive title","text":"Self-contained finished lore.","keywords":["name","place"]}]}`
  return [
    {
      role: 'system',
      content: `${basePrompt}\n\n${direction[b.moment]}\n${freedom[b.freedom]}${toneBlock}${seedBlock}\n\n${output}`,
    },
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
        .map((t) => ({ speaker: t.role, text: t.content.slice(-a.turnChars) }))
    : []
  const character = a.character && card ? sliceCard(card, a.cardChars) : undefined
  const characterExtras = a.cardExtras && card ? sliceCardExtras(card, a.cardExtrasChars) : undefined
  const signals = [...context.map((t) => t.text), target.title, target.text].filter(Boolean)
  const records = collectLore(world, a, signals, target.id)
  const worldBookLore = collectWorldBooks(worldBookEntries, a, signals)
  const basePrompt = world.customPreset.trim() || preset
  const toneBlock = world.tone.trim() ? `\nWorld tone & lens: ${world.tone.trim()}` : ''
  const output = `Write exactly 1 fresh replacement entry for the category "${target.category}" to replace the previous draft shown in replacedDraft. Offer a distinct angle, fresher detail, or tighter connection to the world—do not repeat the previous title or wording. Give it a unique title, 2–4 concise sentences (under 100 words), and 2–5 specific activation keywords.
Return one valid JSON object only: {"entries":[{"category":"${target.category}","title":"Distinctive title","text":"Self-contained finished lore.","keywords":["name","place"]}]}`
  return [
    {
      role: 'system',
      content: `${basePrompt}\n\n${direction.scene}\n${freedom[a.freedom]}${toneBlock}\n\n${output}`,
    },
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
