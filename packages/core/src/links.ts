import type { ScrollToOptions } from './types'

export type LinkClickAction =
  | { kind: 'anchor'; target: string; options: ScrollToOptions | undefined }
  | { kind: 'navigate' }

export function resolveLinkClick(
  event: PointerEvent | MouseEvent,
  anchors: boolean | ScrollToOptions,
  stopInertiaOnNavigate: boolean
): LinkClickAction | undefined {
  const path = event.composedPath()
  const linkUrls: URL[] = []
  for (const node of path) {
    if (node instanceof HTMLAnchorElement && node.href) {
      linkUrls.push(new URL(node.href))
    }
  }
  if (linkUrls.length === 0) return

  const currentUrl = new URL(window.location.href)

  if (anchors) {
    const anchorUrl = linkUrls.find(
      (targetUrl) =>
        currentUrl.host === targetUrl.host &&
        currentUrl.pathname === targetUrl.pathname &&
        targetUrl.hash
    )

    if (anchorUrl) {
      // hash is URL-encoded (e.g. `#footnote-%E2%80%A0`); decode so it
      // matches the raw HTML id in scrollTo's getElementById
      return {
        kind: 'anchor',
        target: decodeURIComponent(anchorUrl.hash),
        options: typeof anchors === 'object' && anchors ? anchors : undefined,
      }
    }
  }

  if (stopInertiaOnNavigate) {
    const isPageNavigation = linkUrls.some(
      (targetUrl) =>
        currentUrl.host === targetUrl.host &&
        currentUrl.pathname !== targetUrl.pathname
    )

    if (isPageNavigation) {
      return { kind: 'navigate' }
    }
  }
}
