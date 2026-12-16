// Single-pass composedPath() link resolver.
// Returns an anchor hash string for same-page anchor clicks, `true` when
// `stopInertiaOnNavigate` matches a same-host different-pathname link, or `false`.
export function resolveLinkClick(
  event: PointerEvent | MouseEvent,
  anchors: boolean,
  stopInertiaOnNavigate: boolean
): string | boolean {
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

    if (currentUrl.pathname === targetUrl.pathname) {
      if (anchors && targetUrl.hash) {
        // hash is URL-encoded (e.g. `#footnote-%E2%80%A0`); decode so it
        // matches the raw HTML id in scrollTo's getElementById (#520)
        try {
          return decodeURIComponent(targetUrl.hash)
        } catch {
          return targetUrl.hash
        }
      }
    } else if (stopInertiaOnNavigate) {
      shouldNavigate = true
    }
  }

  return shouldNavigate
}
