import { afterEach, beforeEach, expect, test } from 'vitest'

import type { LenisOptions } from '../index'
import Lenis from '../index'

let lenis: Lenis
let content: HTMLElement

const options = { duration: 1, easing: (t: number) => t }

function createLenis(lenisOptions: LenisOptions = {}) {
  lenis = new Lenis(lenisOptions)
  lenis.raf(1)
}

beforeEach(() => {
  content = document.createElement('div')
  content.style.cssText = 'width: 5000px; height: 5000px'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  lenis.destroy()
  content.remove()
  window.scrollTo(0, 0)
})

test.for([
  false,
  true,
])('a scroll started in onComplete keeps its userData and lock, first scroll immediate: %s', (immediate) => {
  createLenis()

  lenis.scrollTo(1000, {
    ...options,
    immediate,
    userData: { id: 'first' },
    onComplete: () => {
      lenis.scrollTo(2000, {
        ...options,
        lock: true,
        userData: { id: 'second' },
      })
    },
  })
  if (!immediate) lenis.raf(1001)
  expect(window.scrollY).toBe(1000)
  expect(lenis.userData).toEqual({ id: 'second' })
  expect(lenis.isLocked).toBe(true)

  lenis.raf(2001)
  expect(window.scrollY).toBe(2000)
  expect(lenis.userData).toEqual({})
  expect(lenis.isLocked).toBe(false)
})

test.for([
  false,
  true,
])('a scroll started in the last scroll event keeps its userData and lock, first scroll immediate: %s', (immediate) => {
  createLenis()

  const off = lenis.on('scroll', () => {
    if (lenis.scroll !== 1000) return
    off()
    lenis.scrollTo(2000, {
      ...options,
      lock: true,
      userData: { id: 'second' },
    })
  })

  lenis.scrollTo(1000, { ...options, immediate, userData: { id: 'first' } })
  if (!immediate) lenis.raf(1001)
  expect(window.scrollY).toBe(1000)
  expect(lenis.userData).toEqual({ id: 'second' })
  expect(lenis.isLocked).toBe(true)

  lenis.raf(2001)
  expect(window.scrollY).toBe(2000)
  expect(lenis.userData).toEqual({})
  expect(lenis.isLocked).toBe(false)
})

test('a scroll that ends keeps the userData and lock of one still running on the other axis', () => {
  createLenis({ orientation: 'both' })

  lenis.x.scrollTo(1000, { ...options, userData: { id: 'x' } })
  lenis.raf(501)
  lenis.y.scrollTo(1000, { ...options, lock: true, userData: { id: 'y' } })
  lenis.raf(1001)
  expect(window.scrollX).toBe(1000)
  expect(window.scrollY).toBe(500)
  expect(lenis.userData).toEqual({ id: 'y' })
  expect(lenis.isLocked).toBe(true)

  lenis.raf(1501)
  expect(window.scrollY).toBe(1000)
  expect(lenis.userData).toEqual({})
  expect(lenis.isLocked).toBe(false)
})

test('a scroll that ends clears its own userData and lock while an earlier one still runs on the other axis', () => {
  createLenis({ orientation: 'both' })

  lenis.x.scrollTo(1000, { ...options, duration: 2, userData: { id: 'x' } })
  lenis.raf(501)
  lenis.y.scrollTo(1000, { ...options, lock: true, userData: { id: 'y' } })
  lenis.raf(1501)
  expect(window.scrollY).toBe(1000)
  expect(window.scrollX).toBe(750)
  expect(lenis.userData).toEqual({})
  expect(lenis.isLocked).toBe(false)
})

test('nothing stays locked when the latest scroll is interrupted while an earlier one runs', () => {
  createLenis({ orientation: 'both' })

  lenis.x.scrollTo(1000, { ...options, userData: { id: 'x' } })
  lenis.raf(501)
  lenis.y.scrollTo(1000, { ...options, lock: true, userData: { id: 'y' } })

  // what Lenis does when `overflow-y` changes
  lenis.y.reset()
  expect(lenis.isLocked).toBe(true)

  lenis.raf(1001)
  expect(window.scrollX).toBe(1000)
  expect(lenis.userData).toEqual({})
  expect(lenis.isLocked).toBe(false)
})
