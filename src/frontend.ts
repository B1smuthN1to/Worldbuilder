import { h, render } from 'preact'
import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { App } from './ui/app'
import { emblem } from './ui/icons'
import type { ThemeMode } from './ui/settings'
import styles from './ui/style.css' with { type: 'text' }
import valley from './ui/valley.svg' with { type: 'text' }
import valleyDark from './ui/valley-dark.svg' with { type: 'text' }
import type { Command, ProgressMessage, Reply, Result, Snapshot } from './world'

declare const __WB_FONTS__: string
const THEME_KEY = 'worldbuilder:theme'

function readSavedTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved
  } catch {
    /* Storage may be unavailable in restricted contexts. */
  }
  return 'auto'
}

function saveTheme(mode: ThemeMode) {
  try {
    localStorage.setItem(THEME_KEY, mode)
  } catch {
    /* Ignore storage errors. */
  }
}

function colorLuminance(cssColor: string): number | null {
  const m = cssColor.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i)
  if (!m) return null
  const alpha = m[4] !== undefined ? Number(m[4]) : 1
  if (alpha < 0.2) return null
  return (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255
}

function detectHostDark(): boolean {
  const html = document.documentElement
  const body = document.body
  const attr = (
    html.getAttribute('data-theme') ||
    html.getAttribute('data-color-scheme') ||
    body?.getAttribute('data-theme') ||
    ''
  ).toLowerCase()
  if (attr.includes('dark') || html.classList.contains('dark') || body?.classList.contains('dark')) {
    return true
  }
  if (attr.includes('light') || html.classList.contains('light') || body?.classList.contains('light'))
    return false
  if (typeof getComputedStyle === 'function') {
    for (const el of [body, html]) {
      if (!el) continue
      const lum = colorLuminance(getComputedStyle(el).backgroundColor)
      if (lum !== null) return lum < 0.35
    }
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  return false
}

function findScrollableAncestor(el: HTMLElement): HTMLElement | null {
  if (typeof getComputedStyle !== 'function') return null
  let cur = el.parentElement
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const oy = getComputedStyle(cur).overflowY
    if (oy === 'auto' || oy === 'scroll') return cur
    if (oy === 'hidden' || oy === 'clip') return null
    cur = cur.parentElement
  }
  return null
}

export function setup(ctx: SpindleFrontendContext) {
  const tab = ctx.ui.registerDrawerTab({
    id: 'world',
    title: 'Worldbuilder',
    shortName: 'World',
    iconSvg: emblem,
    description: 'Build the history, characters and groups in this chat.',
    keywords: ['lore', 'history', 'characters', 'factions', 'time skip'],
  })
  const action = ctx.ui.registerInputBarAction({ id: 'world', label: 'Open Worldbuilder', iconSvg: emblem })
  const host = document.createElement('div')
  host.style.cssText = 'width:100%;min-width:0;display:block;'
  const fonts = document.createElement('style')
  fonts.textContent = typeof __WB_FONTS__ === 'string' ? __WB_FONTS__ : ''
  host.append(fonts)
  const root = host.attachShadow({ mode: 'open' })
  const css = document.createElement('style')
  css.textContent =
    `${styles}\n` +
    `.hero{background-image:url("data:image/svg+xml,${encodeURIComponent(valley)}")}\n` +
    `:host([data-theme='dark']) .hero{background-image:url("data:image/svg+xml,${encodeURIComponent(valleyDark)}")}`
  const mount = document.createElement('div')
  mount.className = 'mount'
  root.append(css, mount)
  tab.root.appendChild(host)

  let scroller: HTMLElement | null = null
  function updateScrollMode() {
    scroller = findScrollableAncestor(host)
    if (scroller) {
      host.dataset.scroll = 'host'
      host.style.height = 'auto'
      host.style.flex = ''
      const cs = getComputedStyle(scroller)
      host.style.setProperty('--host-pad-top', cs.paddingTop || '0px')
      host.style.setProperty('--host-pad-bottom', cs.paddingBottom || '0px')
    } else {
      host.dataset.scroll = 'self'
      host.style.height = '100%'
      host.style.flex = '1 1 auto'
      host.style.removeProperty('--host-pad-top')
      host.style.removeProperty('--host-pad-bottom')
    }
  }
  function scrollTop() {
    if (scroller) scroller.scrollTo(0, 0)
  }

  const pending = new Map<
    string,
    {
      chat: string
      generation: boolean
      stale?: boolean
      onProgress?: (p: ProgressMessage) => void
      bump?: () => void
      finish: (r?: Reply) => void
    }
  >()
  const unsubscribe = ctx.onBackendMessage((payload) => {
    const msg = payload as Reply | ProgressMessage
    if (!msg || typeof msg !== 'object') return
    if ('type' in msg && msg.type === 'progress') {
      const task = pending.get(msg.request)
      if (task && task.chat === msg.chat) {
        task.bump?.()
        task.onProgress?.(msg)
      }
      return
    }
    const r = msg as Reply
    const task = pending.get(r?.request)
    if (task && task.chat === r.chat) {
      const wasStale = Boolean(task.stale)
      task.finish(r)
      if (wasStale && 'snapshot' in r && r.chat === chat) {
        sequence++
        draw()
      }
    }
  })
  function send(chat: string, command: Command, onProgress?: (p: ProgressMessage) => void): Promise<Result> {
    const uuid = ctx.uuid
    if (!uuid || (ctx.host.capabilities['frontend-uuid-v1'] ?? 0) < 1)
      return Promise.reject(new Error('Update Lumiverse to use frontend UUIDs.'))
    return new Promise((resolve, reject) => {
      const request = uuid.v4()
      const generation = command.type === 'generate' || command.type === 'reroll'
      const timeoutMs = generation ? 195000 : command.type === 'exportBook' ? 120000 : 25000
      let timer = setTimeout(() => {
        if (generation) stop(chat, request)
        pending.get(request)?.finish()
      }, timeoutMs)
      const bump = () => {
        clearTimeout(timer)
        timer = setTimeout(() => {
          if (generation) stop(chat, request)
          pending.get(request)?.finish()
        }, timeoutMs)
      }
      pending.set(request, {
        chat,
        generation,
        onProgress,
        bump,
        finish(r) {
          pending.delete(request)
          clearTimeout(timer)
          if (!r) reject(new Error('No response from Worldbuilder. Check extension permissions and reload.'))
          else if ('error' in r) reject(new Error(r.error))
          else resolve(r)
        },
      })
      try {
        ctx.sendToBackend({ request, chat, command })
      } catch (e) {
        pending.delete(request)
        clearTimeout(timer)
        reject(e)
      }
    })
  }
  function stop(chat: string, request: string) {
    try {
      ctx.sendToBackend({ chat, request, cancel: true })
    } catch {
      /* On host unload the backend timeout still bounds the work. */
    }
  }
  const cancel = (chat: string) => {
    for (const [request, p] of pending) if (p.chat === chat && p.generation) stop(chat, request)
  }
  async function connections() {
    if (!ctx.connections) throw new Error('Connection listing unavailable.')
    const rows = await ctx.connections.list()
    const active = ctx.connections.getActive?.()?.activeProfileId
    return rows.map((p) => ({
      id: p.id,
      name: p.name,
      model: p.model,
      active: active ? p.id === active : p.is_default,
    }))
  }
  function indicate(s: Snapshot['suggestion']) {
    tab.setBadge(s ? '✦' : null)
    action.setLabel(
      s?.kind === 'skip' ? 'Explore a time skip' : s ? 'Build an opening history' : 'Open Worldbuilder',
    )
  }
  let theme: ThemeMode = readSavedTheme()
  let resolvedTheme: 'light' | 'dark' = theme === 'auto' ? (detectHostDark() ? 'dark' : 'light') : theme
  host.dataset.theme = resolvedTheme

  let chat: string | null = null
  let sequence = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function draw() {
    render(
      h(App, {
        key: chat || 'none',
        chat,
        sequence,
        send,
        connections,
        cancel,
        indicate,
        theme,
        resolvedTheme,
        setTheme,
        scrollTop,
      }),
      mount,
    )
  }

  function applyTheme(next: ThemeMode) {
    theme = next
    resolvedTheme = theme === 'auto' ? (detectHostDark() ? 'dark' : 'light') : theme
    host.dataset.theme = resolvedTheme
    draw()
  }

  function setTheme(next: ThemeMode) {
    saveTheme(next)
    applyTheme(next)
  }

  function sync() {
    updateScrollMode()
    const next = ctx.getActiveChat().chatId
    if (chat !== next) {
      if (chat) {
        for (const p of pending.values()) if (p.chat === chat) p.stale = true
        cancel(chat)
      }
      chat = next
      indicate(null)
    }
    action.setEnabled(!!chat)
    sequence++
    draw()
  }
  function refresh() {
    clearTimeout(timer)
    timer = setTimeout(sync, 180)
  }

  const media =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null
  const onThemeChange = () => {
    if (theme === 'auto') applyTheme('auto')
  }
  media?.addEventListener?.('change', onThemeChange)
  const observer = typeof MutationObserver !== 'undefined' ? new MutationObserver(onThemeChange) : null
  const obsOpts = { attributes: true, attributeFilter: ['class', 'data-theme', 'data-color-scheme', 'style'] }
  observer?.observe(document.documentElement, obsOpts)
  if (document.body) observer?.observe(document.body, obsOpts)
  const onResize = () => updateScrollMode()
  window.addEventListener?.('resize', onResize)
  const layoutFrame =
    typeof requestAnimationFrame === 'function' ? requestAnimationFrame(updateScrollMode) : 0

  const cleanups = [
    unsubscribe,
    action.onClick(() => tab.activate()),
    tab.onActivate(sync),
    ctx.events.on('CHAT_SWITCHED', sync),
    ...[
      'CHAT_CHANGED',
      'MESSAGE_SENT',
      'MESSAGE_EDITED',
      'MESSAGE_SWIPED',
      'MESSAGE_DELETED',
      'GENERATION_ENDED',
    ].map((event) => ctx.events.on(event, refresh)),
    () => media?.removeEventListener?.('change', onThemeChange),
    () => observer?.disconnect(),
    () => window.removeEventListener?.('resize', onResize),
    () => {
      if (layoutFrame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(layoutFrame)
    },
  ]
  sync()
  return () => {
    clearTimeout(timer)
    if (chat) cancel(chat)
    cleanups.forEach((fn) => fn())
    render(null, mount)
    for (const p of pending.values()) p.finish()
    host.remove()
    action.destroy()
    tab.destroy()
  }
}
