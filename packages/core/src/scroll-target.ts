export interface ResolveScrollTargetParams {
  target: number | string | Element
  offset: number
  limit: number
  animatedScroll: number
  isHorizontal: boolean
  isWindowWrapper: boolean
  rootElement: HTMLElement
}

/**
 * Resolve a scrollTo target (number, keyword, `#id`, CSS selector, or Element)
 * into a numeric scroll coordinate, accounting for nested wrapper offsets and
 * CSS `scroll-margin` / `scroll-padding`.
 */
export function resolveScrollTarget({
  target,
  offset,
  limit,
  animatedScroll,
  isHorizontal,
  isWindowWrapper,
  rootElement,
}: ResolveScrollTargetParams): number | undefined {
  if (typeof target === 'number') {
    return target + offset
  }

  if (typeof target === 'string') {
    if (
      target === 'top' ||
      target === 'left' ||
      target === 'start' ||
      target === '#'
    ) {
      return offset
    }

    if (target === 'bottom' || target === 'right' || target === 'end') {
      return limit + offset
    }
  }

  let node: Element | null = null

  if (typeof target === 'string') {
    // getElementById accepts any valid HTML id (e.g. `#footnote-†`),
    // querySelector would reject it as an invalid CSS selector
    node = target.startsWith('#')
      ? document.getElementById(target.slice(1))
      : document.querySelector(target)

    if (!node) {
      if (target === '#top') {
        return offset
      }
      console.warn('Lenis: Target not found', target)
      return undefined
    }
  } else if (target instanceof Element) {
    node = target
  }

  if (!node) return undefined

  let adjustedOffset = offset
  if (!isWindowWrapper) {
    // nested scroll offset correction
    const wrapperRect = rootElement.getBoundingClientRect()
    adjustedOffset -= isHorizontal ? wrapperRect.left : wrapperRect.top
  }

  const rect = node.getBoundingClientRect()

  // Account for scroll-margin CSS property on the target element
  const targetStyle = getComputedStyle(node)
  const scrollMargin = Number.parseFloat(
    isHorizontal ? targetStyle.scrollMarginLeft : targetStyle.scrollMarginTop
  )

  // Account for scroll-padding CSS property on the scroll container
  const containerStyle = getComputedStyle(rootElement)
  const scrollPadding = Number.parseFloat(
    isHorizontal
      ? containerStyle.scrollPaddingLeft
      : containerStyle.scrollPaddingTop
  )

  return (
    (isHorizontal ? rect.left : rect.top) +
    animatedScroll -
    (Number.isNaN(scrollMargin) ? 0 : scrollMargin) -
    (Number.isNaN(scrollPadding) ? 0 : scrollPadding) +
    adjustedOffset
  )
}
