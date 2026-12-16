import { Emitter } from './emitter'

export interface LenisSyncScrollData {
  scroll: number
}

export type LenisSyncCallback = (data: LenisSyncScrollData) => void

export interface LenisSyncOptions {
  /**
   * The scroll container to observe
   * @default window
   */
  wrapper?: Window | HTMLElement
}

/**
 * Synchronizes native scroll position with JS/WebGL overlays on the same frame.
 */
export class LenisSync {
  scroll = 0
  private readonly wrapper: Window | HTMLElement
  private readonly emitter = new Emitter()
  private readonly abortController = new AbortController()

  constructor({ wrapper = window }: LenisSyncOptions = {}) {
    this.wrapper = wrapper
    this.scroll = this.readScroll()

    this.wrapper.addEventListener('scroll', this.onScroll, {
      passive: true,
      signal: this.abortController.signal,
    })
  }

  private readScroll(): number {
    return this.wrapper === window
      ? window.scrollY
      : (this.wrapper as HTMLElement).scrollTop
  }

  private onScroll = () => {
    const scroll = this.readScroll()
    if (scroll === this.scroll) return
    this.scroll = scroll
    this.emitter.emit('scroll', { scroll })
  }

  on(event: 'scroll', callback: LenisSyncCallback): () => void {
    return this.emitter.on(event, callback as (...args: unknown[]) => void)
  }

  off(event: 'scroll', callback: LenisSyncCallback): void {
    this.emitter.off(event, callback as (...args: unknown[]) => void)
  }

  destroy(): void {
    this.abortController.abort()
    this.emitter.destroy()
  }
}
