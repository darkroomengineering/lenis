import { type DebouncedFunction, debounce } from './debounce'

/** Handles wrapper and content dimensions */
export class Dimensions {
  width = 0
  height = 0
  scrollHeight = 0
  scrollWidth = 0
  readonly limit = { x: 0, y: 0 }

  #wrapper: HTMLElement | Window | Element
  #content: HTMLElement | Element
  #debouncedResize?: DebouncedFunction<[]>
  #resizeObserver?: ResizeObserver
  #abortController?: AbortController

  constructor(
    wrapper: HTMLElement | Window | Element,
    content: HTMLElement | Element,
    {
      autoResize = true,
      debounce: debounceValue = 250,
      signal,
    }: {
      autoResize?: boolean
      debounce?: number
      signal?: AbortSignal
    } = {}
  ) {
    this.#wrapper = wrapper
    this.#content = content

    if (autoResize) {
      const debouncedResize = (this.#debouncedResize = debounce(
        this.resize,
        debounceValue
      ))
      const observer = (this.#resizeObserver = new ResizeObserver(
        debouncedResize
      ))

      if (wrapper instanceof Window) {
        const s =
          signal ?? (this.#abortController = new AbortController()).signal
        window.addEventListener('resize', debouncedResize, { signal: s })
      } else {
        observer.observe(wrapper)
      }

      observer.observe(content)
    }

    this.resize()
  }

  destroy() {
    this.#debouncedResize?.cancel()
    this.#abortController?.abort()
    this.#resizeObserver?.disconnect()
  }

  resize = () => {
    this.onWrapperResize()
    this.onContentResize()
  }

  onWrapperResize = () => {
    const wrapper = this.#wrapper
    if (wrapper instanceof Window) {
      this.width = window.innerWidth
      this.height = window.innerHeight
    } else {
      this.width = wrapper.clientWidth
      this.height = wrapper.clientHeight
    }
    this.#syncLimit()
  }

  onContentResize = () => {
    const target =
      this.#wrapper instanceof Window ? this.#content : this.#wrapper
    this.scrollHeight = target.scrollHeight
    this.scrollWidth = target.scrollWidth
    this.#syncLimit()
  }

  #syncLimit() {
    this.limit.x = this.scrollWidth - this.width
    this.limit.y = this.scrollHeight - this.height
  }
}
