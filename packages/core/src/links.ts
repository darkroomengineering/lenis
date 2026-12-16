export type LinkClickAction =
  | { type: 'anchor'; target: string }
  | { type: 'navigate' }
  | { type: 'none' }

export interface ResolveLinkClickOptions {
  anchors: boolean
  stopInertiaOnNavigate: boolean
}

/**
 * Single-pass composedPath() link resolver.
 * Returns the first matching same-page anchor action, or a navigation action
 * when `stopInertiaOnNavigate` is enabled for a same-host different-pathname link.
 */
export function resolveLinkClick(
  event: PointerEvent | MouseEvent,
  { anchors, stopInertiaOnNavigate }: ResolveLinkClickOptions
): LinkClickAction {
  let currentUrl: URL | undefined
  let shouldNavigate = false

  for (const node of event.composedPath()) {
    if (!(node instanceof HTMLAnchorElement) || !node.href) continue

    let targetUrl: URL
    try {
      targetUrl = new URL(node.href)
    } catch {
      continue
    }

    currentUrl ??= new URL(window.location.href)

    if (currentUrl.host !== targetUrl.host) continue

    if (
      anchors &&
      currentUrl.pathname === targetUrl.pathname &&
      targetUrl.hash
    ) {
      // hash is URL-encoded (e.g. `#footnote-%E2%80%A0`); decode so it
      // matches the raw HTML id in scrollTo's getElementById (#520)
      let target: string
      try {
        target = decodeURIComponent(targetUrl.hash)
      } catch {
        target = targetUrl.hash
      }
      return { type: 'anchor', target }
    }

    if (stopInertiaOnNavigate && currentUrl.pathname !== targetUrl.pathname) {
      shouldNavigate = true
    }
  }

  return shouldNavigate ? { type: 'navigate' } : { type: 'none' }
}
