import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../../core/index'
import Snap from '../index'

let lenis: Lenis
let snap: Snap
let content: HTMLElement
let section: HTMLElement

// A 400px section that scrolls inside, 1000px into the page
function setup(orientation: 'vertical' | 'horizontal') {
  const isHorizontal = orientation === 'horizontal'
  content = document.createElement('div')
  content.style.cssText = isHorizontal
    ? 'width: 5000px; padding-left: 1000px'
    : 'height: 5000px; padding-top: 1000px'
  section = document.createElement('div')
  section.style.cssText = 'width: 400px; height: 400px; overflow: auto'
  const inner = document.createElement('div')
  inner.style.cssText = 'width: 2000px; height: 2000px'
  section.append(inner)
  content.append(section)
  document.body.append(content)
  lenis = new Lenis({ autoRaf: true, orientation })
  snap = new Snap(lenis, { duration: 0.1 })
}

beforeEach(() => {
  document.body.style.margin = '0'
  window.scrollTo(0, 0)
})

afterEach(() => {
  snap.destroy()
  lenis.destroy()
  content.remove()
  window.scrollTo(0, 0)
})

test('a section scrolled inside keeps its snap point when the page resizes', async () => {
  setup('vertical')
  snap.addElement(section)
  const [element] = snap.elements.values()
  expect(element!.rect.top).toBe(1000)

  section.scrollTop = 300
  // 200px more above the section, like an image that loads
  content.style.paddingTop = '1200px'

  // measured again 500ms after the page resized
  await expect.poll(() => element!.rect.top, { timeout: 3000 }).not.toBe(1000)
  expect(element!.rect.top).toBe(1200)

  snap.goTo(0)
  await expect.poll(() => window.scrollY).toBe(1200)
})

test('a section scrolled inside has the right snap point on a horizontal page', async () => {
  setup('horizontal')
  section.scrollLeft = 300
  snap.addElement(section)
  snap.goTo(0)

  await expect.poll(() => lenis.isScrolling).toBe(false)
  expect(window.scrollX).toBe(1000)
})

test('an element inside a scrolled section keeps the same snap point', () => {
  setup('vertical')
  section.style.position = 'relative'
  section.scrollTop = 300
  const child = section.firstElementChild as HTMLElement
  snap.addElement(child)
  snap.addElement(child, { ignoreTransform: true })

  const tops = [...snap.elements.values()].map(({ rect }) => rect.top)
  expect(tops).toEqual([1000, 1000])
})

// `scrollTop` of the body is the scroll of the page without a doctype
test('the scroll of a page without a doctype is counted once', async () => {
  setup('vertical')
  const frame = document.createElement('iframe')
  // a `srcdoc` never needs a doctype, a blob does
  const html = `<html><body style="margin: 0">
    <div style="height: 5000px; padding-top: 2000px"><p style="margin: 0">target</p></div>
    <script type="module">
      import Lenis from '${new URL('../../core/index.ts', import.meta.url).href}'
      import Snap from '${new URL('../index.ts', import.meta.url).href}'
      scrollTo(0, 500)
      const snap = new Snap(new Lenis())
      snap.addElement(document.querySelector('p'))
      const [{ rect }] = snap.elements.values()
      parent.postMessage({ mode: document.compatMode, top: rect.top }, '*')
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

  expect((await message).data).toEqual({ mode: 'BackCompat', top: 2000 })
})
