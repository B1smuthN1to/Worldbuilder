export const CHARS_PER_TOKEN = 4

export function estimateTokens(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return Math.max(1, Math.ceil(trimmed.length / CHARS_PER_TOKEN))
}

export function truncateToTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return ''
  const maxChars = maxTokens * CHARS_PER_TOKEN
  if (text.length <= maxChars) return text
  const slice = text.slice(0, maxChars)
  const boundary = slice.lastIndexOf(' ')
  return (boundary > maxChars * 0.75 ? slice.slice(0, boundary) : slice).trimEnd()
}

export function tailToTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return ''
  const maxChars = maxTokens * CHARS_PER_TOKEN
  if (text.length <= maxChars) return text
  const slice = text.slice(-maxChars)
  const boundary = slice.indexOf(' ')
  return (boundary !== -1 && boundary < maxChars * 0.2 ? slice.slice(boundary + 1) : slice).trimStart()
}
