import type { CharacterDTO, LlmMessageDTO } from 'lumiverse-spindle-types'
import type { Author, Brief, Entry, World } from './world'
import type { Turn } from './moments'
import { direction, preset, freedom } from './preset'
import { recall } from './recall'

function sliceCard(card: CharacterDTO, budget: number) {
  const d = Math.max(150, Math.floor(budget * 0.5))
  const s = Math.max(150, Math.floor(budget * 0.3))
  const p = Math.max(100, budget - d - s)
  return {
    name: card.name,
    description: card.description.slice(0, d),
    personality: card.personality.slice(0, p),
    scenario: card.scenario.slice(0, s),
  }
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

export function generationMessages(
  world: World,
  b: Brief,
  turns: Turn[],
  card?: CharacterDTO | null,
): LlmMessageDTO[] {
  const context = b.recent
    ? turns
        .filter((t) => !t.hidden && t.role !== 'system')
        .slice(-b.contextTurns)
        .map((t) => ({ speaker: t.role, text: t.content.slice(-b.turnChars) }))
    : []
  const character = b.character && card ? sliceCard(card, b.cardChars) : undefined
  const seed = b.seedId ? world.entries.find((e) => e.id === b.seedId) : undefined
  const records = collectLore(
    world,
    b,
    [...context.map((t) => t.text), b.focus, seed?.title ?? '', seed?.text ?? ''].filter(Boolean),
    undefined,
    seed?.id,
  )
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
): LlmMessageDTO[] {
  const context = a.recent
    ? turns
        .filter((t) => !t.hidden && t.role !== 'system')
        .slice(-a.contextTurns)
        .map((t) => ({ speaker: t.role, text: t.content.slice(-a.turnChars) }))
    : []
  const character = a.character && card ? sliceCard(card, a.cardChars) : undefined
  const records = collectLore(
    world,
    a,
    [...context.map((t) => t.text), target.title, target.text].filter(Boolean),
    target.id,
  )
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
        establishedLore: records,
        recentTurns: context,
      }),
    },
  ]
}
