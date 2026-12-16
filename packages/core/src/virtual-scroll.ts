import { Emitter } from './emitter'
import type { VirtualScrollCallback } from './types'

const LINE_HEIGHT = 100 / 6

function getTouch(event: TouchEvent) {
  return (
    event.targetTouches?.[0] ??
    (event as unknown as Partial<Pick<Touch, 'clientX' | 'clientY'>>)
  )
}

export class VirtualScroll {
  touchStart = {
    x: 0,
    y: 0,
  }
  lastDelta = {
    x: 0,
    y: 0,
  }
  window = {
    width: 0,
    height: 0,
  }
  private readonly emitter = new Emitter()
  private readonly abortController = new AbortController()

  constructor(
    element: HTMLElement,
    private options = { wheelMultiplier: 1, touchMultiplier: 1 }
  ) {
    const { signal } = this.abortController
    const listenerOptions: AddEventListenerOptions = {
      passive: false,
      signal,
    }

    window.addEventListener('resize', this.onWindowResize, { signal })
    this.onWindowResize()

    element.addEventListener('wheel', this.onWheel, listenerOptions)
    element.addEventListener('touchstart', this.onTouchStart, listenerOptions)
    element.addEventListener('touchmove', this.onTouchMove, listenerOptions)
    element.addEventListener('touchend', this.onTouchEnd, listenerOptions)
  }

  // Add an event listener for the given event and callback
  on(event: string, callback: VirtualScrollCallback) {
    return this.emitter.on(event, callback as (...args: unknown[]) => void)
  }

  // Remove all event listeners and clean up
  destroy() {
    this.emitter.destroy()
    this.abortController.abort()
  }

  onTouchStart = (event: TouchEvent) => {
    const { clientX = 0, clientY = 0 } = getTouch(event)
    const { touchStart, lastDelta } = this

    touchStart.x = clientX
    touchStart.y = clientY
    lastDelta.x = lastDelta.y = 0

    this.emitter.emit('scroll', {
      deltaX: 0,
      deltaY: 0,
      event,
    })
  }

  onTouchMove = (event: TouchEvent) => {
    const { clientX = 0, clientY = 0 } = getTouch(event)
    const { touchStart, lastDelta } = this
    const { touchMultiplier } = this.options

    const deltaX = -(clientX - touchStart.x) * touchMultiplier
    const deltaY = -(clientY - touchStart.y) * touchMultiplier

    touchStart.x = clientX
    touchStart.y = clientY
    lastDelta.x = deltaX
    lastDelta.y = deltaY

    this.emitter.emit('scroll', {
      deltaX,
      deltaY,
      event,
    })
  }

  onTouchEnd = (event: TouchEvent) => {
    this.emitter.emit('scroll', {
      deltaX: this.lastDelta.x,
      deltaY: this.lastDelta.y,
      event,
    })
  }

  onWheel = (event: WheelEvent) => {
    // deltaMode has to be read before the deltas. Firefox reports a mouse
    // wheel in lines, but an event whose deltas are read first answers in
    // pixels instead (and deltaMode then says pixels), converted with a line
    // height Firefox takes from the page. The wheel step would then depend on
    // the page instead of LINE_HEIGHT (#131)
    const { deltaMode } = event
    let { deltaX, deltaY } = event

    if (deltaMode === 1) {
      deltaX *= LINE_HEIGHT
      deltaY *= LINE_HEIGHT
    } else if (deltaMode === 2) {
      deltaX *= this.window.width
      deltaY *= this.window.height
    }

    const { wheelMultiplier } = this.options
    deltaX *= wheelMultiplier
    deltaY *= wheelMultiplier

    this.emitter.emit('scroll', { deltaX, deltaY, event })
  }

  onWindowResize = () => {
    this.window.width = window.innerWidth
    this.window.height = window.innerHeight
  }
}
