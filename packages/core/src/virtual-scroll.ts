import { Emitter } from './emitter'
import type { VirtualScrollCallback } from './types'

const LINE_HEIGHT = 100 / 6

function getDeltaMultiplier(deltaMode: number, size: number): number {
  if (deltaMode === 1) return LINE_HEIGHT
  if (deltaMode === 2) return size
  return 1
}

function getTouchCoordinates(event: TouchEvent): {
  clientX: number
  clientY: number
} {
  const touch = event.targetTouches?.[0]
  if (touch) return touch

  if ('clientX' in event && 'clientY' in event) {
    return event as unknown as { clientX: number; clientY: number }
  }

  return { clientX: 0, clientY: 0 }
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
    private element: HTMLElement,
    private options = { wheelMultiplier: 1, touchMultiplier: 1 }
  ) {
    const { signal } = this.abortController
    const listenerOptions: AddEventListenerOptions = {
      passive: false,
      signal,
    }

    window.addEventListener('resize', this.onWindowResize, { signal })
    this.onWindowResize()

    this.element.addEventListener('wheel', this.onWheel, listenerOptions)
    this.element.addEventListener(
      'touchstart',
      this.onTouchStart,
      listenerOptions
    )
    this.element.addEventListener(
      'touchmove',
      this.onTouchMove,
      listenerOptions
    )
    this.element.addEventListener('touchend', this.onTouchEnd, listenerOptions)
  }

  /**
   * Add an event listener for the given event and callback
   *
   * @param event Event name
   * @param callback Callback function
   */
  on(event: string, callback: VirtualScrollCallback) {
    return this.emitter.on(event, callback as (...args: unknown[]) => void)
  }

  /** Remove all event listeners and clean up */
  destroy() {
    this.emitter.destroy()
    this.abortController.abort()
  }

  /**
   * Event handler for 'touchstart' event
   *
   * @param event Touch event
   */
  onTouchStart = (event: TouchEvent) => {
    const { clientX, clientY } = getTouchCoordinates(event)

    this.touchStart.x = clientX
    this.touchStart.y = clientY

    this.lastDelta.x = 0
    this.lastDelta.y = 0

    this.emitter.emit('scroll', {
      deltaX: 0,
      deltaY: 0,
      event,
    })
  }

  /** Event handler for 'touchmove' event */
  onTouchMove = (event: TouchEvent) => {
    const { clientX, clientY } = getTouchCoordinates(event)

    const deltaX = -(clientX - this.touchStart.x) * this.options.touchMultiplier
    const deltaY = -(clientY - this.touchStart.y) * this.options.touchMultiplier

    this.touchStart.x = clientX
    this.touchStart.y = clientY

    this.lastDelta.x = deltaX
    this.lastDelta.y = deltaY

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

  /** Event handler for 'wheel' event */
  onWheel = (event: WheelEvent) => {
    // deltaMode has to be read before the deltas. Firefox reports a mouse
    // wheel in lines, but an event whose deltas are read first answers in
    // pixels instead (and deltaMode then says pixels), converted with a line
    // height Firefox takes from the page. The wheel step would then depend on
    // the page instead of LINE_HEIGHT (#131)
    const { deltaMode } = event
    let { deltaX, deltaY } = event

    const multiplierX = getDeltaMultiplier(deltaMode, this.window.width)
    const multiplierY = getDeltaMultiplier(deltaMode, this.window.height)

    deltaX *= multiplierX * this.options.wheelMultiplier
    deltaY *= multiplierY * this.options.wheelMultiplier

    this.emitter.emit('scroll', { deltaX, deltaY, event })
  }

  onWindowResize = () => {
    this.window.width = window.innerWidth
    this.window.height = window.innerHeight
  }
}
