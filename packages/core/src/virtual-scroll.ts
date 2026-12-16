import type { VirtualScrollCallback } from './types'

const LINE_HEIGHT = 100 / 6

function getTouch(event: TouchEvent) {
  return (
    event.targetTouches?.[0] ??
    (event as unknown as Partial<Pick<Touch, 'clientX' | 'clientY'>>)
  )
}

export class VirtualScroll {
  touchStart = { x: 0, y: 0 }
  lastDelta = { x: 0, y: 0 }

  #options: { wheelMultiplier: number; touchMultiplier: number }
  #onScroll: VirtualScrollCallback

  constructor(
    element: HTMLElement,
    options: { wheelMultiplier: number; touchMultiplier: number },
    onScroll: VirtualScrollCallback,
    signal: AbortSignal
  ) {
    this.#options = options
    this.#onScroll = onScroll

    const opts: AddEventListenerOptions = { passive: false, signal }
    for (const type of ['wheel', 'touchstart', 'touchmove', 'touchend']) {
      element.addEventListener(type, this, opts)
    }
  }

  handleEvent(event: Event) {
    const { type } = event
    if (type === 'wheel') {
      const e = event as WheelEvent
      // Read deltaMode before deltas so Firefox reports lines instead of pixels (#131)
      const { deltaMode } = e
      let { deltaX, deltaY } = e
      if (deltaMode === 1) {
        deltaX *= LINE_HEIGHT
        deltaY *= LINE_HEIGHT
      } else if (deltaMode === 2) {
        deltaX *= window.innerWidth
        deltaY *= window.innerHeight
      }
      const m = this.#options.wheelMultiplier
      this.#onScroll({ deltaX: deltaX * m, deltaY: deltaY * m, event: e })
      return
    }

    const e = event as TouchEvent
    const { touchStart, lastDelta } = this
    if (type === 'touchend') {
      this.#onScroll({ deltaX: lastDelta.x, deltaY: lastDelta.y, event: e })
      return
    }

    const { clientX = 0, clientY = 0 } = getTouch(e)
    let deltaX = 0
    let deltaY = 0
    if (type === 'touchmove') {
      const m = this.#options.touchMultiplier
      deltaX = -(clientX - touchStart.x) * m
      deltaY = -(clientY - touchStart.y) * m
    }
    touchStart.x = clientX
    touchStart.y = clientY
    lastDelta.x = deltaX
    lastDelta.y = deltaY
    this.#onScroll({ deltaX, deltaY, event: e })
  }
}
