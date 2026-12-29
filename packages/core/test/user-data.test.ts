import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'

let lenis: Lenis
let content: HTMLElement

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.append(content)
  window.scrollTo(0, 0)
  lenis = new Lenis()
  lenis.raf(1)
})

afterEach(() => {
  lenis.destroy()
  content.remove()
  window.scrollTo(0, 0)
})

test.for([false, true])(
  'a scroll started in onComplete keeps its userData, first scroll immediate: %s',
  (immediate) => {
    const options = { duration: 1, easing: (t: number) => t }

    lenis.scrollTo(1000, {
      ...options,
      immediate,
      userData: { id: 'first' },
      onComplete: () => {
        lenis.scrollTo(2000, { ...options, userData: { id: 'second' } })
      },
    })
    if (!immediate) lenis.raf(1001)
    expect(window.scrollY).toBe(1000)
    expect(lenis.userData).toEqual({ id: 'second' })

    lenis.raf(2001)
    expect(window.scrollY).toBe(2000)
    expect(lenis.userData).toEqual({})
  }
)

test.for([false, true])(
  'a scroll started in the last scroll event keeps its userData, first scroll immediate: %s',
  (immediate) => {
    const options = { duration: 1, easing: (t: number) => t }

    const off = lenis.on('scroll', () => {
      if (lenis.scroll !== 1000) return
      off()
      lenis.scrollTo(2000, { ...options, userData: { id: 'second' } })
    })

    lenis.scrollTo(1000, { ...options, immediate, userData: { id: 'first' } })
    if (!immediate) lenis.raf(1001)
    expect(window.scrollY).toBe(1000)
    expect(lenis.userData).toEqual({ id: 'second' })

    lenis.raf(2001)
    expect(window.scrollY).toBe(2000)
    expect(lenis.userData).toEqual({})
  }
)
