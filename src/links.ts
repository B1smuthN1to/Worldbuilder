import type { Entry } from './world'

export type TextSegment = { text: string; targetId?: string; targetTitle?: string }

const isWordChar = (ch: string | undefined) => !!ch && /[\p{L}\p{M}\p{N}]/u.test(ch)

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function entryTerms(entry: Entry): string[] {
  const terms = [entry.title, ...entry.keywords].map((t) => t.trim()).filter((t) => t.length >= 3)
  return [...new Set(terms)]
}

function mentionsTerm(text: string, term: string): boolean {
  const pattern = new RegExp(escapeRegExp(term), 'giu')
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    const before = text[match.index - 1]
    const after = text[match.index + match[0].length]
    if (!isWordChar(before) && !isWordChar(after)) return true
  }
  return false
}

export function findSegments(entry: Entry, all: Entry[]): TextSegment[] {
  const others = all.filter((other) => other.id !== entry.id)
  if (!others.length) return [{ text: entry.text }]

  const candidates: Array<{ term: string; id: string; title: string }> = []
  for (const other of others) {
    for (const term of entryTerms(other)) {
      candidates.push({ term, id: other.id, title: other.title })
    }
  }
  candidates.sort((a, b) => b.term.length - a.term.length)

  const hits: Array<{ start: number; end: number; targetId: string; targetTitle: string }> = []
  const occupied = (start: number, end: number) => hits.some((h) => start < h.end && end > h.start)

  for (const cand of candidates) {
    const pattern = new RegExp(escapeRegExp(cand.term), 'giu')
    let match: RegExpExecArray | null
    while ((match = pattern.exec(entry.text)) !== null) {
      const start = match.index
      const end = start + match[0].length
      if (isWordChar(entry.text[start - 1]) || isWordChar(entry.text[end])) continue
      if (occupied(start, end)) continue
      hits.push({ start, end, targetId: cand.id, targetTitle: cand.title })
      break // Link first occurrence of each candidate term cleanly.
    }
  }
  if (!hits.length) return [{ text: entry.text }]

  hits.sort((a, b) => a.start - b.start)
  const segments: TextSegment[] = []
  let cursor = 0
  for (const hit of hits) {
    if (hit.start > cursor) segments.push({ text: entry.text.slice(cursor, hit.start) })
    segments.push({
      text: entry.text.slice(hit.start, hit.end),
      targetId: hit.targetId,
      targetTitle: hit.targetTitle,
    })
    cursor = hit.end
  }
  if (cursor < entry.text.length) segments.push({ text: entry.text.slice(cursor) })
  return segments
}

export function findBacklinks(entry: Entry, all: Entry[]): Entry[] {
  const terms = entryTerms(entry)
  if (!terms.length) return []
  return all.filter((other) => other.id !== entry.id && terms.some((term) => mentionsTerm(other.text, term)))
}
