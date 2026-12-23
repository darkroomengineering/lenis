import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../../core/index'
import type { LenisOptions } from '../../core/index'
import Snap from '../index'

// A horizontal page scrolls on `deltaY` too (`gestureOrientation: 'both'`), the
// only delta a mouse wheel has. Snap has to follow it like Lenis does.

let lenis: Lenis
let snap: Snap
let content: HTMLElement
let panel: HTMLElement
let started = 0

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function setup(options: LenisOptions = {}) {
  lenis = new Lenis({ autoRaf: true, orientation: 'horizontal', ...options })
  snap = new Snap(lenis, {
    type: 'lock',
    distanceThreshold: '100%',
    debounce: 0,
    duration: 0.1,
    onSnapStart: () => {
      started++
    },
  })
  for (const point of [0, 300, 600]) snap.add(point)
}

function wheel(target: EventTarget, deltaX: number, deltaY: number) {
  target.dispatchEvent(
    new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true })
  )
}

beforeEach(() => {
  started = 0
  content = document.createElement('div')
  content.style.cssText = 'position: relative; width: 5000px; height: 100px'
  panel = document.createElement('div')
  panel.style.cssText = 'width: 100px; height: 100px; overflow-y: auto'
  panel.innerHTML = '<div style="height: 1000px"></div>'
  content.append(panel)
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  snap.destroy()
  lenis.destroy()
  content.remove()
})

test('lock: a mouse wheel goes to the next snap point and back', async () => {
  setup()

  wheel(content, 0, 100)
  await expect.poll(() => window.scrollX).toBe(300)
  await expect.poll(() => lenis.isScrolling).toBe(false)

  wheel(content, 0, -100)
  await expect.poll(() => window.scrollX).toBe(0)
})

test('lock: a wheel during a page turn counts once it is over', async () => {
  setup()
  // the second wheel lands during the turn, and settles after it
  snap.destroy()
  snap = new Snap(lenis, { type: 'lock', debounce: 300, duration: 0.2 })
  for (const point of [0, 300, 600]) snap.add(point)

  wheel(content, 0, 100)
  await expect.poll(() => lenis.isLocked).toBe(true)
  wheel(content, 0, 100)

  await expect.poll(() => window.scrollX, { timeout: 3000 }).toBe(600)
})

test('lock: Page Down goes to the next snap point', async () => {
  setup({ smoothKeyboard: true })

  document.body.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'PageDown',
      bubbles: true,
      cancelable: true,
    })
  )
  await expect.poll(() => window.scrollX).toBe(300)
})

test('a wheel that scrolls something else does not turn the page', async () => {
  setup()

  panel.setAttribute('data-lenis-prevent', '')
  wheel(panel, 0, 100)
  await sleep(200)

  expect(window.scrollX).toBe(0)
  expect(started).toBe(0)
})

test('a wheel over a nested Lenis does not turn the page', async () => {
  setup()

  const nested = new Lenis({ autoRaf: true, wrapper: panel, content: panel })
  wheel(panel, 0, 100)
  // its smooth scroll takes about as long as the default timeout
  await expect.poll(() => panel.scrollTop, { timeout: 5000 }).toBe(100)
  nested.destroy()

  expect(window.scrollX).toBe(0)
  expect(started).toBe(0)
})
