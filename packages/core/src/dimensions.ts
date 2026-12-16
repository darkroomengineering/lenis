import { type DebouncedFunction, debounce } from './debounce'

/** Handles wrapper and content dimensions */
export class Dimensions {
  width = 0
  height = 0
  scrollHeight = 0
  scrollWidth = 0

  private debouncedResize?: DebouncedFunction<[]>
  private resizeObserver?: ResizeObserver
  private abortController?: AbortController

  constructor(
    private wrapper: HTMLElement | Window | Element,
    private content: HTMLElement | Element,
    { autoResize = true, debounce: debounceValue = 250 } = {}
  ) {
    if (autoResize) {
      const debouncedResize = (this.debouncedResize = debounce(
        this.resize,
        debounceValue
      ))
      const observer = (this.resizeObserver = new ResizeObserver(
        debouncedResize
      ))

      if (wrapper instanceof Window) {
        const ac = (this.abortController = new AbortController())
        window.addEventListener('resize', debouncedResize, {
          signal: ac.signal,
        })
      } else {
        observer.observe(wrapper)
      }

      observer.observe(content)
    }

    this.resize()
  }

  destroy() {
    this.debouncedResize?.cancel()
    this.abortController?.abort()
    this.resizeObserver?.disconnect()
  }

  resize = () => {
    this.onWrapperResize()
    this.onContentResize()
  }

  onWrapperResize = () => {
    const { wrapper } = this
    if (wrapper instanceof Window) {
      this.width = window.innerWidth
      this.height = window.innerHeight
    } else {
      this.width = wrapper.clientWidth
      this.height = wrapper.clientHeight
    }
  }

  onContentResize = () => {
    const target = this.wrapper instanceof Window ? this.content : this.wrapper
    this.scrollHeight = target.scrollHeight
    this.scrollWidth = target.scrollWidth
  }

  get limit() {
    return {
      x: this.scrollWidth - this.width,
      y: this.scrollHeight - this.height,
    }
  }
}
