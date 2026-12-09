interface NestedScrollCache {
  time: number
  hasOverflowX: boolean
  hasOverflowY: boolean
  isScrollableX: boolean
  isScrollableY: boolean
  scrollWidth: number
  scrollHeight: number
  clientWidth: number
  clientHeight: number
  hasOverscrollBehaviorX: boolean
  hasOverscrollBehaviorY: boolean
}

const CACHE_TTL = 2000
const nestedScrollCache = new WeakMap<HTMLElement, NestedScrollCache>()

function isOverflowScrollable(value: string): boolean {
  return value === 'auto' || value === 'overlay' || value === 'scroll'
}

export function isNestedAdoptable(
  element: HTMLElement,
  hasExistingInstance: boolean
): boolean {
  if (hasExistingInstance) return false
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ||
    element.isContentEditable
  ) {
    return false
  }
  return true
}

export function getNestedOrientation(
  element: HTMLElement
): 'horizontal' | 'vertical' {
  // Orientation comes from the element's scrollable axis, not the parent.
  // An element scrollable both ways is smoothed vertically; its horizontal
  // gestures stay native.
  const style = getComputedStyle(element)
  const isScrollableX =
    isOverflowScrollable(style.overflowX) &&
    element.scrollWidth > element.clientWidth
  const isScrollableY =
    isOverflowScrollable(style.overflowY) &&
    element.scrollHeight > element.clientHeight
  return isScrollableX && !isScrollableY ? 'horizontal' : 'vertical'
}

export function hasNestedScroll(
  node: HTMLElement,
  { deltaX, deltaY }: { deltaX: number; deltaY: number }
): boolean {
  const time = Date.now()
  let cache = nestedScrollCache.get(node)

  if (!cache || time - cache.time > CACHE_TTL) {
    const computedStyle = window.getComputedStyle(node)
    const hasOverflowX = isOverflowScrollable(computedStyle.overflowX)
    const hasOverflowY = isOverflowScrollable(computedStyle.overflowY)

    if (!(hasOverflowX || hasOverflowY)) {
      nestedScrollCache.set(node, {
        time,
        hasOverflowX: false,
        hasOverflowY: false,
        isScrollableX: false,
        isScrollableY: false,
        scrollWidth: 0,
        scrollHeight: 0,
        clientWidth: 0,
        clientHeight: 0,
        hasOverscrollBehaviorX: false,
        hasOverscrollBehaviorY: false,
      })
      return false
    }

    const scrollWidth = node.scrollWidth
    const scrollHeight = node.scrollHeight
    const clientWidth = node.clientWidth
    const clientHeight = node.clientHeight

    cache = {
      time,
      hasOverflowX,
      hasOverflowY,
      isScrollableX: scrollWidth > clientWidth,
      isScrollableY: scrollHeight > clientHeight,
      scrollWidth,
      scrollHeight,
      clientWidth,
      clientHeight,
      hasOverscrollBehaviorX: computedStyle.overscrollBehaviorX === 'auto',
      hasOverscrollBehaviorY: computedStyle.overscrollBehaviorY === 'auto',
    }
    nestedScrollCache.set(node, cache)
  }

  if (
    !(
      (cache.hasOverflowX && cache.isScrollableX) ||
      (cache.hasOverflowY && cache.isScrollableY)
    )
  ) {
    return false
  }

  const isHorizontal = Math.abs(deltaX) >= Math.abs(deltaY)
  const scroll = Math.round(isHorizontal ? node.scrollLeft : node.scrollTop)
  const maxScroll = isHorizontal
    ? cache.scrollWidth - cache.clientWidth
    : cache.scrollHeight - cache.clientHeight
  const delta = isHorizontal ? deltaX : deltaY
  const hasOverflow = isHorizontal ? cache.hasOverflowX : cache.hasOverflowY
  const isScrollable = isHorizontal ? cache.isScrollableX : cache.isScrollableY
  const hasOverscrollBehavior = isHorizontal
    ? cache.hasOverscrollBehaviorX
    : cache.hasOverscrollBehaviorY

  if (!hasOverscrollBehavior && (scroll >= maxScroll || scroll <= 0)) {
    return true
  }

  const willScroll = delta > 0 ? scroll < maxScroll : scroll > 0

  return willScroll && hasOverflow && isScrollable
}
