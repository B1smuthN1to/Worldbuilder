import type { CharacterDTO, LlmMessageDTO } from 'lumiverse-spindle-types'
import type { Brief, World } from './world'
import type { Turn } from './moments'
import { direction, preset, freedom } from './preset'
import { recall } from './recall'

export function generationMessages(
  world: World,
  b: Brief,
  turns: Turn[],
  card?: CharacterDTO | null,
): LlmMessageDTO[] {
  const context = b.recent
    ? turns
        .filter((t) => !t.hidden && t.role !== 'system')
        .slice(-12)
        .map((t) => ({ speaker: t.role, text: t.content.slice(-1200) }))
    : []
  const character =
    b.character && card
      ? {
          name: card.name,
          description: card.description.slice(0, 3000),
          personality: card.personality.slice(0, 1200),
          scenario: card.scenario.slice(0, 1800),
        }
      : undefined
  const priority = new Set(
    recall(
      { ...world, prefs: { ...world.prefs, inject: true } },
      [...context.map((t) => t.text), b.focus].filter(Boolean),
    ).map((m) => m.id),
  )
  const canon = world.entries
    .filter((e) => e.enabled)
    .sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)))
  const records = []
  let remaining = 16000
  for (const { title, text, category } of canon) {
    if (title.length + text.length > remaining) continue
    records.push({ title, text, category })
    remaining -= title.length + text.length
  }
  const output = `Write exactly ${b.perCategory} new ${b.perCategory === 1 ? 'entry' : 'entries'} for EACH of these categories only: ${b.categories.join(', ')} (${b.categories.length * b.perCategory} total). Use these exact lowercase category keys. Each entry needs a unique title, 2–4 concise sentences of lore (under 100 words), and 2–5 specific activation keywords or short phrases. Include a name, alias or place from the current scene as a keyword where relevant. Avoid generic triggers. Use the language of the story unless the brief requests otherwise.
Return one valid JSON object only. Schema example (replace all example values): {"entries":[{"category":"${b.categories[0]}","title":"Distinctive title","text":"Self-contained finished lore.","keywords":["name","place"]}]}`
  return [
    { role: 'system', content: `${preset}\n\n${direction[b.moment]}\n${freedom[b.freedom]}\n\n${output}` },
    {
      role: 'user',
      content: JSON.stringify({
        brief: b.focus,
        interval: b.elapsed || undefined,
        character,
        establishedLore: records,
        recentTurns: context,
      }),
    },
  ]
}
