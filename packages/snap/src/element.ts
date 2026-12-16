import { type DebouncedFunction, debounce } from './debounce'
import type { SnapDirection } from './types'

type StickyElement = {
  element: HTMLElement
  position: string
  priority: string
}

// Make the element and its sticky offset parents static. Returns them for
// restoring, since a static ancestor is no longer an offset parent.
function removeParentSticky(
  element: HTMLElement,
  removed: StickyElement[] = []
) {
  const position = getComputedStyle(element).position

  if (position === 'sticky') {
    removed.push({
      element,
      position: element.style.getPropertyValue('position'),
      priority: element.style.getPropertyPriority('position'),
    })
    element.style.setProperty('position', 'static')
  }

  if (element.offsetParent) {
    removeParentSticky(element.offsetParent as HTMLElement, removed)
  }

  return removed
}

function addParentSticky(removed: StickyElement[]) {
  for (const { element, position, priority } of removed) {
    if (position) {
      element.style.setProperty('position', position, priority)
    } else {
      element.style.removeProperty('position')
    }
  }
}

function offsetTop(element: HTMLElement, accumulator = 0): number {
  const top = accumulator + element.offsetTop
  if (element.offsetParent) {
    return offsetTop(element.offsetParent as HTMLElement, top)
  }
  return top
}

function offsetLeft(element: HTMLElement, accumulator = 0): number {
  const left = accumulator + element.offsetLeft
  if (element.offsetParent) {
    return offsetLeft(element.offsetParent as HTMLElement, left)
  }
  return left
}

function scrollTop(element: HTMLElement, accumulator = 0): number {
  const top = accumulator + element.scrollTop
  if (element.offsetParent) {
    return scrollTop(element.offsetParent as HTMLElement, top)
  }
  return top + window.scrollY
}

function scrollLeft(element: HTMLElement, accumulator = 0): number {
  const left = accumulator + element.scrollLeft
  if (element.offsetParent) {
    return scrollLeft(element.offsetParent as HTMLElement, left)
  }
  return left + window.scrollX
}

export type SnapElementOptions = {
  align?: string | string[]
  ignoreSticky?: boolean
  ignoreTransform?: boolean
  /**
   * Only trigger this snap point when scrolling in the specified direction:
   * `1` for forward (down/right), `-1` for backward (up/left).
   */
  direction?: SnapDirection
}

type Rect = {
  top: number
  left: number
  width: number
  height: number
  x: number
  y: number
  bottom: number
  right: number
  element: HTMLElement
}

export class SnapElement {
  element: HTMLElement
  options: SnapElementOptions
  align: string[]
  rect: Rect
  wrapperResizeObserver: ResizeObserver
  resizeObserver: ResizeObserver
  debouncedWrapperResize: DebouncedFunction<[]>

  constructor(
    element: HTMLElement,
    {
      align = ['start'],
      ignoreSticky = true,
      ignoreTransform = false,
      direction,
    }: SnapElementOptions = {}
  ) {
    this.element = element
    this.options = { align, ignoreSticky, ignoreTransform, direction }
    this.align = [align].flat()
    this.rect = {
      top: 0,
      left: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      bottom: 0,
      right: 0,
      element,
    }

    this.debouncedWrapperResize = debounce(this.onWrapperResize, 500)

    this.wrapperResizeObserver = new ResizeObserver(this.debouncedWrapperResize)
    this.wrapperResizeObserver.observe(document.body)
    this.onWrapperResize()

    this.resizeObserver = new ResizeObserver(this.onResize)
    this.resizeObserver.observe(this.element)
    this.setRect({
      width: this.element.offsetWidth,
      height: this.element.offsetHeight,
    })
  }

  destroy() {
    this.debouncedWrapperResize.cancel()
    this.wrapperResizeObserver.disconnect()
    this.resizeObserver.disconnect()
  }

  setRect({
    top,
    left,
    width,
    height,
    element,
  }: {
    top?: number
    left?: number
    width?: number
    height?: number
    element?: HTMLElement
  } = {}) {
    top = top ?? this.rect.top
    left = left ?? this.rect.left
    width = width ?? this.rect.width
    height = height ?? this.rect.height
    element = element ?? this.rect.element

    if (
      top === this.rect.top &&
      left === this.rect.left &&
      width === this.rect.width &&
      height === this.rect.height &&
      element === this.rect.element
    ) {
      return
    }

    this.rect.top = top
    this.rect.y = top
    this.rect.width = width
    this.rect.height = height
    this.rect.left = left
    this.rect.x = left
    this.rect.bottom = top + height
    this.rect.right = left + width
    this.rect.element = element
  }

  onWrapperResize = () => {
    let top: number
    let left: number

    const sticky = this.options.ignoreSticky
      ? removeParentSticky(this.element)
      : []
    try {
      if (this.options.ignoreTransform) {
        top = offsetTop(this.element)
        left = offsetLeft(this.element)
      } else {
        const rect = this.element.getBoundingClientRect()
        top = rect.top + scrollTop(this.element)
        left = rect.left + scrollLeft(this.element)
      }
    } finally {
      addParentSticky(sticky)
    }

    this.setRect({ top, left })
  }

  onResize = ([entry]: ResizeObserverEntry[]) => {
    if (!entry?.borderBoxSize[0]) return
    const width = entry.borderBoxSize[0].inlineSize
    const height = entry.borderBoxSize[0].blockSize

    this.setRect({ width, height })
  }
}
