import { debounce } from './debounce'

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

  const isSticky = position === 'sticky'

  if (isSticky) {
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

// Offset from the start of the wrapper's content, or from the page without a
// wrapper. A positioned wrapper is an offset parent, so the walk stops there,
// already inside its border. A static one is skipped: both are then measured
// from the page.
function offsetTop(element: HTMLElement, wrapper?: HTMLElement) {
  let top = 0
  let node: HTMLElement | null = element
  while (node && node !== wrapper) {
    top += node.offsetTop
    node = node.offsetParent as HTMLElement | null
  }
  if (wrapper && !node) top -= offsetTop(wrapper) + wrapper.clientTop
  return top
}

function offsetLeft(element: HTMLElement, wrapper?: HTMLElement) {
  let left = 0
  let node: HTMLElement | null = element
  while (node && node !== wrapper) {
    left += node.offsetLeft
    node = node.offsetParent as HTMLElement | null
  }
  if (wrapper && !node) left -= offsetLeft(wrapper) + wrapper.clientLeft
  return left
}

function scrollTop(element: HTMLElement, accumulator = 0) {
  const top = accumulator + element.scrollTop
  if (element.offsetParent) {
    return scrollTop(element.offsetParent as HTMLElement, top)
  }
  return top + window.scrollY
}

function scrollLeft(element: HTMLElement, accumulator = 0) {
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
  // the scroll container, unset when the page itself scrolls
  wrapper?: HTMLElement
  align: string[]
  // @ts-expect-error
  rect: Rect = {}
  wrapperResizeObserver: ResizeObserver
  resizeObserver: ResizeObserver
  debouncedWrapperResize: (() => void) & { cancel: () => void }

  constructor(
    element: HTMLElement,
    {
      align = ['start'],
      ignoreSticky = true,
      ignoreTransform = false,
    }: SnapElementOptions = {},
    wrapper?: HTMLElement,
    content?: Element
  ) {
    this.element = element
    this.wrapper = wrapper

    this.options = { align, ignoreSticky, ignoreTransform }

    this.align = [align].flat()

    this.debouncedWrapperResize = debounce(this.onWrapperResize, 500)

    this.wrapperResizeObserver = new ResizeObserver(this.debouncedWrapperResize)
    this.wrapperResizeObserver.observe(document.body)
    // what moves inside a wrapper does not resize the page
    if (wrapper && content) this.wrapperResizeObserver.observe(content)
    this.onWrapperResize()

    this.resizeObserver = new ResizeObserver(this.onResize)
    this.resizeObserver.observe(this.element)
    this.setRect({
      width: this.element.offsetWidth,
      height: this.element.offsetHeight,
    })
  }

  destroy() {
    this.wrapperResizeObserver.disconnect()
    this.resizeObserver.disconnect()
    this.debouncedWrapperResize.cancel()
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
    )
      return

    this.rect.top = top
    this.rect.y = top
    this.rect.width = width
    this.rect.height = height
    this.rect.left = left
    this.rect.x = left
    this.rect.bottom = top + height
    this.rect.right = left + width
  }

  onWrapperResize = () => {
    let top: number | undefined
    let left: number | undefined

    const sticky = this.options.ignoreSticky
      ? removeParentSticky(this.element)
      : []
    const { wrapper } = this
    if (this.options.ignoreTransform) {
      top = offsetTop(this.element, wrapper)
      left = offsetLeft(this.element, wrapper)
    } else {
      const rect = this.element.getBoundingClientRect()
      if (wrapper) {
        // where it sits in the wrapper's content, wherever the wrapper is
        const wrapperRect = wrapper.getBoundingClientRect()
        top = rect.top - wrapperRect.top - wrapper.clientTop + wrapper.scrollTop
        left =
          rect.left - wrapperRect.left - wrapper.clientLeft + wrapper.scrollLeft
      } else {
        top = rect.top + scrollTop(this.element)
        left = rect.left + scrollLeft(this.element)
      }
    }
    addParentSticky(sticky)

    this.setRect({ top, left })
  }

  onResize = ([entry]: ResizeObserverEntry[]) => {
    if (!entry?.borderBoxSize[0]) return
    const width = entry.borderBoxSize[0].inlineSize
    const height = entry.borderBoxSize[0].blockSize

    this.setRect({ width, height })
  }
}
