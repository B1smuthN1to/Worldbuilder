export const moments = {
  opening: 'Opening',
  scene: 'Ongoing scene',
  skip: 'Time skip',
  capture: 'Capture canon',
} as const
export type Moment = keyof typeof moments
export type Turn = { id: string; role: string; content: string; hidden?: boolean }
export type Suggestion = { kind: 'opening' | 'skip'; key: string; elapsed: string }

// Look for a transition, not a reference to the past ("three years ago") or a plan.
const duration = String.raw`(?:(?:\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|many|a few|a couple of)\s+)?(?:hours?|days?|weeks?|months?|seasons?|summers?|winters?|years?|decades?|centuries)`
const jumps = [
  new RegExp(
    String.raw`\b${duration}\s+(?:later|pass(?:ed|es)?|(?:had|have|has)\s+(?:passed|gone by)|went by)\b`,
    'i',
  ),
  new RegExp(
    String.raw`\b(?:time[\s-]*skip|fast[\s-]*forward)(?:[\s:]+(?:(?:of|by|to)\s+)?${duration})?\b`,
    'i',
  ),
  /(?:^|[.!?\n*—])\s*((?:the next|next|the following)\s+(?:morning|day|week|month|spring|summer|autumn|winter|year))\b/i,
]
function transitionIn(text: string) {
  for (const pattern of jumps) {
    const hit = pattern.exec(text.slice(-4000))
    if (hit) return hit[1] ?? hit[0]
  }
}

export function suggest(turns: Turn[], hasEntries: boolean, dismissed: string): Suggestion | null {
  const visible = turns.filter((t) => !t.hidden && t.role !== 'system')
  for (const turn of visible.slice(-3).reverse()) {
    const transition = transitionIn(turn.content)
    if (transition) {
      const key = `skip:${turn.id}:${transition.toLowerCase()}`
      return key === dismissed ? null : { kind: 'skip', key, elapsed: transition }
    }
  }
  if (!hasEntries && visible.length <= 2 && dismissed !== 'opening' && !dismissed.startsWith('skip:')) {
    return { kind: 'opening', key: 'opening', elapsed: '' }
  }
  return null
}
