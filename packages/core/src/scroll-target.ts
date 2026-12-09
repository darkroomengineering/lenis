export interface ScrollTargetContext {
  wrapper: Window | HTMLElement | Element
  rootElement: HTMLElement
  isHorizontal: boolean
  animatedScroll: number
  limit: number
}

export function resolveScrollTarget(
  _target: number | string | Element,
  offset: number,
  context: ScrollTargetContext
): number | undefined {
  let target: number | string | Element = _target
  let adjustedOffset = offset

  if (
    typeof target === 'string' &&
    ['top', 'left', 'start', '#'].includes(target)
  ) {
    target = 0
  } else if (
    typeof target === 'string' &&
    ['bottom', 'right', 'end'].includes(target)
  ) {
    target = context.limit
  } else {
    let node: Element | null = null

    if (typeof target === 'string') {
      // getElementById accepts any valid HTML id (e.g. `#footnote-†`),
      // querySelector would reject it as an invalid CSS selector
      node = target.startsWith('#')
        ? document.getElementById(target.slice(1))
        : document.querySelector(target)

      if (!node) {
        if (target === '#top') {
          target = 0
        } else {
          console.warn('Lenis: Target not found', target)
        }
      }
    } else if (target instanceof Element) {
      node = target
    }

    if (node) {
      if (context.wrapper !== window) {
        const wrapperRect = context.rootElement.getBoundingClientRect()
        adjustedOffset -= context.isHorizontal
          ? wrapperRect.left
          : wrapperRect.top
      }

      const rect = node.getBoundingClientRect()

      const targetStyle = getComputedStyle(node)
      const scrollMargin = context.isHorizontal
        ? Number.parseFloat(targetStyle.scrollMarginLeft)
        : Number.parseFloat(targetStyle.scrollMarginTop)

      const containerStyle = getComputedStyle(context.rootElement)
      const scrollPadding = context.isHorizontal
        ? Number.parseFloat(containerStyle.scrollPaddingLeft)
        : Number.parseFloat(containerStyle.scrollPaddingTop)

      target =
        (context.isHorizontal ? rect.left : rect.top) +
        context.animatedScroll -
        (Number.isNaN(scrollMargin) ? 0 : scrollMargin) -
        (Number.isNaN(scrollPadding) ? 0 : scrollPadding)
    }
  }

  if (typeof target !== 'number') return

  return target + adjustedOffset
}
