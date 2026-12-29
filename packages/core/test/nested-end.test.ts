import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'
import type { LenisOptions } from '../index'

// In Firefox this scroller stops at 800.4px, while its rounded sizes say 801px.
// Chromium and WebKit stop at the rounded value.

const instances: Lenis[] = []
let scroller: HTMLElement
let content: HTMLElement

function createLenis(options: LenisOptions) {
  const lenis = new Lenis(options)
  instances.push(lenis)
  return lenis
}

function send(event: Event) {
  scroller.dispatchEvent(event)
}

const wheel = (deltaY: number) =>
  send(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }))

beforeEach(() => {
  scroller = document.createElement('div')
  scroller.style.cssText = 'width: 300px; height: 200.1px; overflow: auto'
  scroller.innerHTML = '<div style="height: 1000.5px"></div>'
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.style.margin = '0'
  document.body.append(scroller, content)
  window.scrollTo(0, 0)
  scroller.scrollTop = 9999
})

afterEach(() => {
  for (const lenis of instances.splice(0)) lenis.destroy()
  scroller.remove()
  content.remove()
})

test('at the end of a nested scroller, the wheel scrolls the page', () => {
  const page = createLenis({ allowNestedScroll: true })

  wheel(100)
  expect(page.targetScroll).toBe(100)
})

test('at the end of a nested instance, the wheel scrolls the page', () => {
  const nested = createLenis({
    wrapper: scroller,
    content: scroller.firstElementChild!,
  })
  const page = createLenis({})

  wheel(100)
  expect(page.targetScroll).toBe(100)

  // back up, the nested one scrolls
  wheel(-100)
  expect(page.targetScroll).toBe(100)
  expect(nested.targetScroll).toBeLessThan(750)
})

test('at the end of a nested instance, a key scrolls the page', () => {
  createLenis({
    wrapper: scroller,
    content: scroller.firstElementChild!,
    smoothKeyboard: true,
  })
  const page = createLenis({ smoothKeyboard: true })

  send(
    new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
    })
  )
  expect(page.targetScroll).toBe(40)
})
