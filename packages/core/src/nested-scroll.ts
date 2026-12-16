import type { Orientation } from './types'

const NESTED_SCROLL_CACHE_TTL = 2000

interface NestedScrollCache {
  time: number
  hasOverflowX: boolean
  hasOverflowY: boolean
  isScrollableX: boolean
  isScrollableY: boolean
  hasOverscrollBehaviorX: boolean
  hasOverscrollBehaviorY: boolean
  scrollWidth: number
  scrollHeight: number
  clientWidth: number
  clientHeight: number
}

const nestedScrollCache = new WeakMap<HTMLElement, NestedScrollCache>()

function isOverflowScrollable(overflow: string): boolean {
  return overflow === 'auto' || overflow === 'overlay' || overflow === 'scroll'
}

function getNestedScrollCache(node: HTMLElement): NestedScrollCache {
  const now = Date.now()
  const cached = nestedScrollCache.get(node)
  if (cached && now - cached.time <= NESTED_SCROLL_CACHE_TTL) {
    return cached
  }

  const computedStyle = window.getComputedStyle(node)
  const hasOverflowX = isOverflowScrollable(computedStyle.overflowX)
  const hasOverflowY = isOverflowScrollable(computedStyle.overflowY)

  if (!hasOverflowX && !hasOverflowY) {
    const entry: NestedScrollCache = {
      time: now,
      hasOverflowX: false,
      hasOverflowY: false,
      isScrollableX: false,
      isScrollableY: false,
      hasOverscrollBehaviorX: false,
      hasOverscrollBehaviorY: false,
      scrollWidth: 0,
      scrollHeight: 0,
      clientWidth: 0,
      clientHeight: 0,
    }
    nestedScrollCache.set(node, entry)
    return entry
  }

  const scrollWidth = node.scrollWidth
  const scrollHeight = node.scrollHeight
  const clientWidth = node.clientWidth
  const clientHeight = node.clientHeight

  const entry: NestedScrollCache = {
    time: now,
    hasOverflowX,
    hasOverflowY,
    isScrollableX: scrollWidth > clientWidth,
    isScrollableY: scrollHeight > clientHeight,
    hasOverscrollBehaviorX: computedStyle.overscrollBehaviorX === 'auto',
    hasOverscrollBehaviorY: computedStyle.overscrollBehaviorY === 'auto',
    scrollWidth,
    scrollHeight,
    clientWidth,
    clientHeight,
  }
  nestedScrollCache.set(node, entry)
  return entry
}

export function hasNestedScroll(
  node: HTMLElement,
  { deltaX, deltaY }: { deltaX: number; deltaY: number }
): boolean {
  const cache = getNestedScrollCache(node)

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

/** Whether a nested scroller can be adopted by `allowNestedScroll: 'smooth'` */
export function isNestedAdoptable(
  element: HTMLElement,
  hasInstance: boolean
): boolean {
  // one instance per element, manual instances included
  if (hasInstance) return false

  // form fields and editable content keep their native scroll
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

/**
 * Determine the primary scroll axis of a nested scrollable element.
 * An element scrollable both ways defaults to vertical.
 */
export function getNestedOrientation(element: HTMLElement): Orientation {
  const style = getComputedStyle(element)
  const isScrollableX =
    isOverflowScrollable(style.overflowX) &&
    element.scrollWidth > element.clientWidth
  const isScrollableY =
    isOverflowScrollable(style.overflowY) &&
    element.scrollHeight > element.clientHeight

  return isScrollableX && !isScrollableY ? 'horizontal' : 'vertical'
}
