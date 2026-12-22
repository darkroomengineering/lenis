import { afterEach, beforeEach, expect, test } from 'vitest'

// Lenis sees an overflow change through the transition of this stylesheet
import '../lenis.css'
import type { LenisOptions } from '../index'
import Lenis from '../index'

// Whether Lenis can scroll, and how far, comes from the page: its overflow
// and the size of its content

const root = document.documentElement

let lenis: Lenis
let content: HTMLElement

function createLenis(options?: LenisOptions) {
  lenis = new Lenis(options)
  return lenis
}

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  lenis.destroy()
  root.style.removeProperty('overflow')
  document.body.style.removeProperty('overflow')
  content.remove()
})

test('a page that fits in the viewport is not scrollable', () => {
  content.style.height = '10px'
  createLenis()

  expect(lenis.isScrollable).toBe(false)
  expect(lenis.maxScroll).toBe(0)
  expect(lenis.progress).toBe(0)
})

test.for([
  'hidden',
  'clip',
])('overflow: %s on the root stops the scroll where it is, until it is removed', async (overflow) => {
  createLenis()
  const scroll = lenis.scrollTo(4000, { duration: 2 })
  await expect.poll(() => window.scrollY).toBeGreaterThan(100)

  root.style.overflow = overflow
  expect(await scroll).toBe(false)
  expect(lenis.isScrollable).toBe(false)
  expect(lenis.isScrolling).toBe(false)

  root.style.removeProperty('overflow')
  await expect.poll(() => lenis.isScrollable).toBe(true)
})

test('overflow: hidden on the body counts for the page', () => {
  document.body.style.overflow = 'hidden'

  expect(createLenis().isScrollable).toBe(false)
})

test('scrollTo runs on a page with overflow: hidden, like the native one', () => {
  root.style.overflow = 'hidden'
  createLenis()

  void lenis.scrollTo(500, { immediate: true })

  expect(window.scrollY).toBe(500)
})

test('maxScroll follows the content', async () => {
  createLenis({ dimensions: { debounce: 20 } })
  const { maxScroll } = lenis
  expect(maxScroll).toBe(5000 - root.clientHeight)

  content.style.height = '6000px'

  await expect.poll(() => lenis.maxScroll).toBe(maxScroll + 1000)
})

test('autoResize: false waits for resize()', async () => {
  createLenis({ dimensions: { autoResize: false } })
  const { maxScroll } = lenis

  content.style.height = '6000px'
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(lenis.maxScroll).toBe(maxScroll)

  lenis.resize()
  expect(lenis.maxScroll).toBe(maxScroll + 1000)
})
