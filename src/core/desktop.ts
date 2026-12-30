import type { ThemeMode } from './types'

/** True inside the Tauri desktop shell (http://tauri.localhost), false in browsers. */
export const isDesktop = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** Keeps the native title bar on the same side as the app theme. */
export async function syncDesktopTheme(theme: ThemeMode): Promise<void> {
  if (!isDesktop()) return
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    await getCurrentWindow().setTheme(theme === 'industrial' ? 'dark' : 'light')
  } catch {
    /* older shell or missing permission: keep the system title bar */
  }
}

/**
 * Desktop-only shell niceties: the window title follows the open book, and
 * browser shortcuts / context menu that would reload or inspect the app go
 * away so it behaves like an app, not like a tab.
 */
export function polishDesktopShell(): void {
  if (!isDesktop()) return

  let lastTitle = ''
  const syncTitle = async () => {
    const title = document.title || 'Open Reader'
    if (title === lastTitle) return
    lastTitle = title
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window')
      await getCurrentWindow().setTitle(title)
    } catch {
      /* title stays as configured */
    }
  }
  const title = document.querySelector('title')
  if (title) {
    new MutationObserver(syncTitle).observe(title, {
      childList: true,
      characterData: true,
      subtree: true,
    })
  }
  void syncTitle()

  document.addEventListener('contextmenu', (event) => {
    const target = event.target as Element | null
    if (target?.closest('input, textarea, [contenteditable="true"]')) return
    event.preventDefault()
  })
  document.addEventListener(
    'keydown',
    (event) => {
      const mod = event.ctrlKey || event.metaKey
      if (event.key === 'F5' || (mod && event.key.toLowerCase() === 'r')) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    true,
  )
}
