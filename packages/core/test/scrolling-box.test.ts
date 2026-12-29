import { afterEach, beforeEach, expect, test } from 'vitest'
import { page } from 'vitest/browser'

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

test('maxScroll follows a viewport that only changes in height', async () => {
  const { innerWidth, innerHeight } = window
  createLenis({ dimensions: { debounce: 20 } })
  // a ResizeObserver always runs once at the start
  await new Promise((resolve) => setTimeout(resolve, 100))

  try {
    await page.viewport(innerWidth, innerHeight - 200)

    await expect.poll(() => lenis.maxScroll).toBe(5000 - innerHeight + 200)
  } finally {
    await page.viewport(innerWidth, innerHeight)
  }
})

test('a percentage scroll-padding follows a wrapper that was just resized', () => {
  const wrapper = document.createElement('div')
  wrapper.style.cssText = 'height: 400px; overflow: auto; scroll-padding: 10%'
  wrapper.innerHTML =
    '<div style="height: 5000px; padding-top: 2000px"><p style="margin: 0">target</p></div>'
  content.append(wrapper)
  createLenis({ wrapper, content: wrapper.firstElementChild as HTMLElement })

  wrapper.style.height = '200px'
  void lenis.scrollTo(wrapper.querySelector('p')!, { immediate: true })

  expect(wrapper.scrollTop).toBe(1980)
})

test('a page without a doctype scrolls', async () => {
  createLenis()
  const frame = document.createElement('iframe')
  frame.style.cssText = 'width: 300px; height: 400px; border: 0'
  // a `srcdoc` never needs a doctype, a blob does
  const html = `<html style="scroll-padding: 10%"><body style="margin: 0">
    <div style="height: 3000px; padding-top: 2000px"><p style="margin: 0">target</p></div>
    <script type="module">
      import Lenis from '${new URL('../index.ts', import.meta.url).href}'
      const lenis = new Lenis()
      lenis.scrollTo('p', { immediate: true })
      const { isScrollable, maxScroll } = lenis
      const mode = document.compatMode
      parent.postMessage({ mode, isScrollable, maxScroll, scroll: scrollY }, '*')
    </script></body></html>`
  frame.src = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
  const message = new Promise<MessageEvent>((resolve) => {
    window.addEventListener('message', function listener(event) {
      if (event.source !== frame.contentWindow) return
      window.removeEventListener('message', listener)
      resolve(event)
    })
  })
  content.append(frame)

  expect((await message).data).toEqual({
    mode: 'BackCompat',
    isScrollable: true,
    maxScroll: 4600,
    scroll: 1960,
  })
})
