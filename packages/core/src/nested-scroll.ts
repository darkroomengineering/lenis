import type { Orientation } from './types'

const CACHE_TTL = 2000

// [time, hasOverflowX, hasOverflowY, maxScrollX, maxScrollY, autoOverscrollX, autoOverscrollY]
type NestedScrollEntry = [
  number,
  boolean,
  boolean,
  number,
  number,
  boolean,
  boolean,
]

const nestedScrollCache = new WeakMap<HTMLElement, NestedScrollEntry | number>()

function isOverflowScrollable(overflow: string): boolean {
  return overflow === 'auto' || overflow === 'overlay' || overflow === 'scroll'
}

function getNestedScrollCache(node: HTMLElement): NestedScrollEntry | null {
  const now = Date.now()
  const cached = nestedScrollCache.get(node)
  if (cached !== undefined) {
    if (typeof cached === 'number') {
      if (now - cached <= CACHE_TTL) return null
    } else if (now - cached[0] <= CACHE_TTL) {
      return cached
    }
  }

  const style = getComputedStyle(node)
  const hasX = isOverflowScrollable(style.overflowX)
  const hasY = isOverflowScrollable(style.overflowY)

  if (!hasX && !hasY) {
    nestedScrollCache.set(node, now)
    return null
  }

  const entry: NestedScrollEntry = [
    now,
    hasX,
    hasY,
    node.scrollWidth - node.clientWidth,
    node.scrollHeight - node.clientHeight,
    style.overscrollBehaviorX === 'auto',
    style.overscrollBehaviorY === 'auto',
  ]
  nestedScrollCache.set(node, entry)
  return entry
}

export function hasNestedScroll(
  node: HTMLElement,
  deltaX: number,
  deltaY: number
): boolean {
  const cache = getNestedScrollCache(node)
  if (!cache) return false

  const [, hasX, hasY, maxX, maxY, autoX, autoY] = cache
  if (!((hasX && maxX > 0) || (hasY && maxY > 0))) {
    return false
  }

  const isHorizontal = Math.abs(deltaX) >= Math.abs(deltaY)
  const scroll = Math.round(isHorizontal ? node.scrollLeft : node.scrollTop)
  const maxScroll = isHorizontal ? maxX : maxY
  const delta = isHorizontal ? deltaX : deltaY
  const hasOverflow = isHorizontal ? hasX : hasY
  const autoOverscroll = isHorizontal ? autoX : autoY

  if (!autoOverscroll && (scroll >= maxScroll || scroll <= 0)) {
    return true
  }

  return (
    (delta > 0 ? scroll < maxScroll : scroll > 0) &&
    hasOverflow &&
    maxScroll > 0
  )
}

// Whether a nested scroller can be adopted by `allowNestedScroll: 'smooth'`
export function isNestedAdoptable(element: HTMLElement): boolean {
  // form fields and editable content keep their native scroll
  return !(
    element.isContentEditable ||
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  )
}

// Determine the primary scroll axis of a nested scrollable element.
// An element scrollable both ways defaults to vertical.
export function getNestedOrientation(element: HTMLElement): Orientation {
  const cache = getNestedScrollCache(element)
  if (!cache) return 'vertical'
  const [, hasX, hasY, maxX, maxY] = cache
  return hasX && maxX > 0 && !(hasY && maxY > 0) ? 'horizontal' : 'vertical'
}
