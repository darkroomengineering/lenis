import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import Lenis from '../index'

// setScroll writes the animation as a relative scroll, so scroll-state(scrolled)
// picks it up, and reads the delta from the live position (#596)

let lenis: Lenis | undefined
let content: HTMLElement
let scroller: HTMLElement

// A 200px tall (or wide) scroller with 2000px of content
function createScroller({ horizontal = false } = {}) {
  const element = document.createElement('div')
  element.style.width = '300px'
  element.style.height = '200px'
  element.style.overflow = horizontal ? 'auto hidden' : 'hidden auto'
  const inner = document.createElement('div')
  inner.style.width = horizontal ? '3000px' : '100%'
  inner.style.height = horizontal ? '100%' : '2000px'
  element.append(inner)
  return element
}

beforeEach(() => {
  document.body.style.margin = '0'
  content = document.createElement('div')
  content.style.height = '5000px'
  scroller = createScroller()
  document.body.append(scroller, content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  vi.restoreAllMocks()
  lenis?.destroy()
  lenis = undefined
  scroller.remove()
  content.remove()
  window.scrollTo(0, 0)
})

test('window: scrolls by the delta from the live position', () => {
  lenis = new Lenis()
  const scrollBy = vi.spyOn(window, 'scrollBy')

  window.scrollTo(0, 100)
  lenis.scrollTo(300, { immediate: true })

  expect(scrollBy).toHaveBeenCalledTimes(1)
  expect(scrollBy).toHaveBeenCalledWith({ top: 200, behavior: 'instant' })
  expect(window.scrollY).toBe(300)
})

test('window horizontal: scrolls by the delta from the live position', () => {
  const wide = document.createElement('div')
  wide.style.width = '5000px'
  wide.style.height = '100px'
  document.body.append(wide)
  lenis = new Lenis({ orientation: 'horizontal' })
  const scrollBy = vi.spyOn(window, 'scrollBy')

  window.scrollTo(100, 0)
  lenis.scrollTo(300, { immediate: true })

  expect(scrollBy).toHaveBeenCalledWith({ left: 200, behavior: 'instant' })
  expect(window.scrollX).toBe(300)

  wide.remove()
})

test('element wrapper: scrolls by the delta from the live position', () => {
  lenis = new Lenis({
    wrapper: scroller,
    content: scroller.firstElementChild!,
  })
  const scrollBy = vi.spyOn(scroller, 'scrollBy')

  scroller.scrollTop = 100
  lenis.scrollTo(300, { immediate: true })

  expect(scrollBy).toHaveBeenCalledWith({ top: 200, behavior: 'instant' })
  expect(scroller.scrollTop).toBe(300)
})

test('horizontal element wrapper: scrolls by the delta from the live position', () => {
  scroller.remove()
  scroller = createScroller({ horizontal: true })
  document.body.prepend(scroller)
  lenis = new Lenis({
    wrapper: scroller,
    content: scroller.firstElementChild!,
    orientation: 'horizontal',
  })
  const scrollBy = vi.spyOn(scroller, 'scrollBy')

  scroller.scrollLeft = 100
  lenis.scrollTo(300, { immediate: true })

  expect(scrollBy).toHaveBeenCalledWith({ left: 200, behavior: 'instant' })
  expect(scroller.scrollLeft).toBe(300)
})

test('window: skips a zero delta', () => {
  lenis = new Lenis()
  window.scrollTo(0, 100)
  const scrollBy = vi.spyOn(window, 'scrollBy')

  // the native scroll lands before its event reaches Lenis
  lenis.scrollTo(100, { immediate: true })

  expect(scrollBy).not.toHaveBeenCalled()
})
