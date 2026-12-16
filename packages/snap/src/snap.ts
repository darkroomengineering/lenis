import type Lenis from 'lenis'
import type { VirtualScrollData } from 'lenis'

import { type DebouncedFunction, debounce } from './debounce'
import type { SnapElementOptions } from './element'
import { SnapElement } from './element'
import type { SnapItem, SnapOptions } from './types'
import type { UID } from './uid'
import { uid } from './uid'

// TODO:
// - fix wheel scrolling after limits (see console scroll to)
// - arrow, spacebar

type RequiredPick<T, F extends keyof T> = Omit<T, F> & Required<Pick<T, F>>

/**
 * Snap class to handle the snap functionality
 *
 * @example
 * const snap = new Snap(lenis, {
 *   type: 'mandatory', // 'mandatory', 'proximity' or 'lock'
 *   onSnapStart: (snap) => {
 *     console.log('onSnapStart', snap)
 *   },
 *   onSnapComplete: (snap) => {
 *     console.log('onSnapComplete', snap)
 *   },
 * })
 *
 * snap.add(500) // snap at 500px
 *
 * const removeSnap = snap.add(500)
 *
 * if (someCondition) {
 *   removeSnap()
 * }
 */
export class Snap {
  options: RequiredPick<SnapOptions, 'type' | 'debounce' | 'mode'>
  elements = new Map<UID, SnapElement>()
  snaps = new Map<UID, SnapItem>()
  viewport: { width: number; height: number } = {
    width: window.innerWidth,
    height: window.innerHeight,
  }
  #phase: 'idle' | 'stopped' | 'destroyed' = 'idle'
  onSnapDebounced: DebouncedFunction<[VirtualScrollData]>
  currentSnapIndex?: number

  private readonly abortController = new AbortController()

  get isStopped(): boolean {
    return this.#phase !== 'idle'
  }

  set isStopped(value: boolean) {
    if (this.#phase === 'destroyed') return
    if (value) {
      this.#phase = 'stopped'
      this.onSnapDebounced.cancel()
    } else {
      this.#phase = 'idle'
    }
  }

  constructor(
    private lenis: Lenis,
    {
      type = 'proximity',
      mode = 'closest',
      lock,
      lerp,
      easing,
      duration,
      distanceThreshold = '50%', // useless when type is "mandatory"
      debounce: debounceDelay = 500,
      onSnapStart,
      onSnapComplete,
    }: SnapOptions = {}
  ) {
    if (!window.lenis) {
      window.lenis = {}
    }

    window.lenis.snap = true

    this.options = {
      type,
      mode,
      lock,
      lerp,
      easing,
      duration,
      distanceThreshold,
      debounce: debounceDelay,
      onSnapStart,
      onSnapComplete,
    }

    this.onWindowResize()
    window.addEventListener('resize', this.onWindowResize, {
      signal: this.abortController.signal,
    })

    this.onSnapDebounced = debounce(this.onSnap, this.options.debounce)

    this.lenis.on('virtual-scroll', this.onSnapDebounced)
  }

  private get isLocked(): boolean {
    return this.options.type === 'lock' || this.options.lock === true
  }

  /**
   * Destroy the snap instance
   */
  destroy() {
    if (this.#phase === 'destroyed') return
    this.#phase = 'destroyed'
    this.onSnapDebounced.cancel()
    this.lenis.off('virtual-scroll', this.onSnapDebounced)
    this.abortController.abort()
    this.elements.forEach((element) => {
      element.destroy()
    })
    this.elements.clear()
    this.snaps.clear()
  }

  /**
   * Start the snap after it has been stopped
   */
  start() {
    if (this.#phase === 'stopped') {
      this.#phase = 'idle'
    }
  }

  /**
   * Stop the snap
   */
  stop() {
    if (this.#phase === 'idle') {
      this.#phase = 'stopped'
      this.onSnapDebounced.cancel()
    }
  }

  /**
   * Add a snap point (numeric scroll position or element) to the snap instance
   *
   * @param target The scroll value or element to snap to
   * @param options Optional element/direction snap options
   * @returns Unsubscribe function
   */
  add(value: number, options?: Pick<SnapItem, 'direction'>): () => void
  add(element: HTMLElement, options?: SnapElementOptions): () => void
  add(target: number | HTMLElement, options?: SnapElementOptions): () => void {
    if (typeof target === 'number') {
      const id = uid()
      const item: SnapItem =
        options?.direction !== undefined
          ? { value: target, direction: options.direction }
          : { value: target }

      this.snaps.set(id, item)

      return () => {
        this.snaps.delete(id)
      }
    }

    return this.addElement(target, options)
  }

  /**
   * Add an element to the snap instance
   *
   * @param element The element to add
   * @param options The options for the element
   * @returns Unsubscribe function
   */
  addElement(
    element: HTMLElement,
    options: SnapElementOptions = {}
  ): () => void {
    const id = uid()

    this.elements.set(id, new SnapElement(element, options))

    return () => {
      this.elements.get(id)?.destroy()
      return this.elements.delete(id)
    }
  }

  addElements(
    elements: HTMLElement[],
    options: SnapElementOptions = {}
  ): () => void {
    const map = [...elements].map((element) =>
      this.addElement(element, options)
    )
    return () => {
      map.forEach((remove) => {
        remove()
      })
    }
  }

  private onWindowResize = () => {
    this.viewport.width = window.innerWidth
    this.viewport.height = window.innerHeight
  }

  private computeSnaps = () => {
    const { isHorizontal } = this.lenis

    const snaps: SnapItem[] = [...this.snaps.values()]

    this.elements.forEach(({ rect, align, options }) => {
      align.forEach((alignment) => {
        let value: number | undefined

        if (alignment === 'start') {
          value = isHorizontal ? rect.left : rect.top
        } else if (alignment === 'center') {
          value = isHorizontal
            ? rect.left + rect.width / 2 - this.viewport.width / 2
            : rect.top + rect.height / 2 - this.viewport.height / 2
        } else if (alignment === 'end') {
          value = isHorizontal
            ? rect.left + rect.width - this.viewport.width
            : rect.top + rect.height - this.viewport.height
        }

        if (typeof value === 'number') {
          snaps.push(
            options.direction !== undefined
              ? { value: Math.ceil(value), direction: options.direction }
              : { value: Math.ceil(value) }
          )
        }
      })
    })

    snaps.sort((a, b) => Math.abs(a.value) - Math.abs(b.value))

    return snaps
  }

  previous() {
    this.goTo((this.currentSnapIndex ?? 0) - 1)
  }

  next() {
    this.goTo((this.currentSnapIndex ?? 0) + 1)
  }

  goTo(index: number) {
    if (this.#phase === 'destroyed') return
    const snaps = this.computeSnaps()

    if (snaps.length === 0) return

    this.currentSnapIndex = Math.max(0, Math.min(index, snaps.length - 1))

    const currentSnap = snaps[this.currentSnapIndex]
    if (currentSnap === undefined) return

    this.lenis.scrollTo(currentSnap.value, {
      duration: this.options.duration,
      easing: this.options.easing,
      lerp: this.options.lerp,
      lock: this.isLocked,
      userData: { initiator: 'snap' },
      onStart: () => {
        if (this.#phase === 'destroyed') return
        this.options.onSnapStart?.({
          index: this.currentSnapIndex,
          ...currentSnap,
        })
      },
      onComplete: () => {
        if (this.#phase === 'destroyed') return
        this.options.onSnapComplete?.({
          index: this.currentSnapIndex,
          ...currentSnap,
        })
      },
    })
  }

  get distanceThreshold() {
    if (this.options.type === 'mandatory') return Number.POSITIVE_INFINITY

    const { isHorizontal } = this.lenis
    const axis = isHorizontal ? 'width' : 'height'

    if (
      typeof this.options.distanceThreshold === 'string' &&
      this.options.distanceThreshold.endsWith('%')
    ) {
      return (
        (Number(this.options.distanceThreshold.replace('%', '')) / 100) *
        this.viewport[axis]
      )
    }

    if (typeof this.options.distanceThreshold === 'number') {
      return this.options.distanceThreshold
    }

    return this.viewport[axis]
  }

  private onSnap = (e: VirtualScrollData) => {
    if (this.isStopped) return

    if (e.event.type === 'touchmove') return

    if (this.isLocked && this.lenis.userData?.initiator === 'snap') return

    const { isHorizontal } = this.lenis
    const delta = isHorizontal ? e.deltaX : e.deltaY
    const scroll = Math.ceil(this.lenis.scroll + delta)

    const snaps = this.computeSnaps()

    if (snaps.length === 0) return

    const scrollDirection = Math.sign(delta) as 1 | -1 | 0
    const isEligible = (item: SnapItem) =>
      item.direction === undefined ||
      (scrollDirection !== 0 && item.direction === scrollDirection)

    const isDirectional =
      this.options.type === 'lock' || this.options.mode === 'directional'

    // `lock` and `directional` advance strictly past the current position.
    // Closest modes include the snap point the page is currently on.
    let prevSnapIndex = -1
    for (let i = snaps.length - 1; i >= 0; i--) {
      const item = snaps[i]!
      if (
        (isDirectional ? item.value < scroll : item.value <= scroll) &&
        isEligible(item)
      ) {
        prevSnapIndex = i
        break
      }
    }

    let nextSnapIndex = -1
    for (let i = 0; i < snaps.length; i++) {
      const item = snaps[i]!
      if (item.value > scroll && isEligible(item)) {
        nextSnapIndex = i
        break
      }
    }

    let snapIndex: number | undefined

    if (isDirectional) {
      if (delta > 0) {
        snapIndex = nextSnapIndex
      } else if (delta < 0) {
        snapIndex = prevSnapIndex
      }
    } else {
      const prevSnap = prevSnapIndex !== -1 ? snaps[prevSnapIndex] : undefined
      const distanceToPrevSnap = prevSnap
        ? Math.abs(scroll - prevSnap.value)
        : Number.POSITIVE_INFINITY

      const nextSnap = nextSnapIndex !== -1 ? snaps[nextSnapIndex] : undefined
      const distanceToNextSnap = nextSnap
        ? Math.abs(scroll - nextSnap.value)
        : Number.POSITIVE_INFINITY

      snapIndex =
        distanceToPrevSnap < distanceToNextSnap ? prevSnapIndex : nextSnapIndex
    }

    if (snapIndex === undefined || snapIndex === -1) return

    snapIndex = Math.max(0, Math.min(snapIndex, snaps.length - 1))

    const snap = snaps[snapIndex]!
    const distance = Math.abs(scroll - snap.value)

    // already on it: nothing to snap to, but next() and previous() start from it
    if (distance === 0 && this.lenis.targetScroll === snap.value) {
      this.currentSnapIndex = snapIndex
      return
    }

    if (distance <= this.distanceThreshold) {
      this.goTo(snapIndex)
    }
  }

  resize() {
    this.elements.forEach((element) => {
      element.onWrapperResize()
    })
  }
}
