const START_TARGETS = ['top', 'left', 'start', '#']
const END_TARGETS = ['bottom', 'right', 'end']

// Resolve a scrollTo target (number, keyword, `#id`, CSS selector, or Element)
// into a numeric scroll coordinate, accounting for nested wrapper offsets and
// CSS `scroll-margin` / `scroll-padding`.
export function resolveScrollTarget(
  target: number | string | Element,
  offset: number,
  limit: number,
  animatedScroll: number,
  isHorizontal: boolean,
  isWindowWrapper: boolean,
  rootElement: HTMLElement
): number | undefined {
  if (typeof target === 'number') return target + offset

  let node: Element | null = null

  if (typeof target === 'string') {
    if (START_TARGETS.includes(target)) return offset
    if (END_TARGETS.includes(target)) return limit + offset

    // getElementById accepts any valid HTML id (e.g. `#footnote-†`),
    // querySelector would reject it as an invalid CSS selector
    node = target.startsWith('#')
      ? document.getElementById(target.slice(1))
      : document.querySelector(target)

    if (!node) {
      if (target === '#top') return offset
      console.warn('Lenis: Target not found', target)
      return
    }
  } else if (target instanceof Element) {
    node = target
  }

  if (!node) return

  if (!isWindowWrapper) {
    const wrapperRect = rootElement.getBoundingClientRect()
    offset -= isHorizontal ? wrapperRect.left : wrapperRect.top
  }

  const rect = node.getBoundingClientRect()
  const scrollMargin =
    Number.parseFloat(
      getComputedStyle(node)[
        isHorizontal ? 'scrollMarginLeft' : 'scrollMarginTop'
      ]
    ) || 0
  const scrollPadding =
    Number.parseFloat(
      getComputedStyle(rootElement)[
        isHorizontal ? 'scrollPaddingLeft' : 'scrollPaddingTop'
      ]
    ) || 0

  return (
    (isHorizontal ? rect.left : rect.top) +
    animatedScroll -
    scrollMargin -
    scrollPadding +
    offset
  )
}
