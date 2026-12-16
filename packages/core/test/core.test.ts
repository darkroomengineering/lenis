import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import { createLenis, type LenisCore } from '../core'
import {
  anchors,
  container,
  horizontal,
  infinite,
  nestedScroll,
  prevent,
  scrollTo,
} from '../plugins'
import { wheel } from './helpers'

let core: LenisCore | undefined
let content: HTMLElement

beforeEach(() => {
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  core?.destroy()
  core = undefined
  content.remove()
})

test('createLenis takes the wheel and animates smoothly to target', async () => {
  const positions: number[] = []
  core = createLenis({ onScroll: (y) => positions.push(y) })

  await wheel(content, { y: 300 })

  expect(core.target).toBe(300)
  await expect.poll(() => window.scrollY, { timeout: 5000 }).toBe(300)
  expect(positions.filter((p) => p > 0 && p < 300).length).toBeGreaterThan(3)
})

test('a stopped core blocks the wheel and start resumes it', async () => {
  core = createLenis()
  core.stop()

  await wheel(content, { y: 300 })
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(window.scrollY).toBe(0)

  core.start()
  await wheel(content, { y: 200 })
  await expect.poll(() => window.scrollY, { timeout: 5000 }).toBe(200)
})

test('wheel deltas smaller than a pixel accumulate (#215)', async () => {
  core = createLenis()

  for (let i = 0; i < 40; i++) {
    content.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 0.25, bubbles: true, cancelable: true })
    )
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }

  await expect.poll(() => window.scrollY, { timeout: 5000 }).toBe(10)
})

test('wheel in lines reads deltaMode before deltaY (#131)', () => {
  core = createLenis()

  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true })
  let unit: 'lines' | 'pixels' | undefined
  const delta = (lines: number) => {
    unit ??= 'pixels'
    return unit === 'lines' ? lines : lines * 40
  }
  Object.defineProperties(event, {
    deltaMode: {
      get: () => {
        unit ??= 'lines'
        return unit === 'lines'
          ? WheelEvent.DOM_DELTA_LINE
          : WheelEvent.DOM_DELTA_PIXEL
      },
    },
    deltaX: { get: () => delta(0) },
    deltaY: { get: () => delta(6) },
  })

  content.dispatchEvent(event)
  expect(core.target).toBe(100)
})

test('ctrl+wheel passes through for pinch-zoom', () => {
  core = createLenis()
  const event = new WheelEvent('wheel', {
    deltaY: 120,
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  })
  content.dispatchEvent(event)

  expect(event.defaultPrevented).toBe(false)
  expect(core.target).toBe(0)
})

test('createLenis skips [data-lenis-prevent] and [data-lenis-prevent-wheel] out of the box', () => {
  const blocked = document.createElement('div')
  blocked.setAttribute('data-lenis-prevent', '')
  const wheelBlocked = document.createElement('div')
  wheelBlocked.setAttribute('data-lenis-prevent-wheel', '')
  content.append(blocked, wheelBlocked)

  core = createLenis()

  for (const el of [blocked, wheelBlocked]) {
    const event = new WheelEvent('wheel', {
      deltaY: 150,
      bubbles: true,
      cancelable: true,
    })
    el.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  }
  expect(core.target).toBe(0)
})

test('prevent plugin skips elements matching a custom predicate', () => {
  const blocked = document.createElement('div')
  blocked.className = 'no-smooth'
  content.append(blocked)

  core = createLenis({
    plugins: [prevent((node) => node.classList.contains('no-smooth'))],
  })

  const event = new WheelEvent('wheel', {
    deltaY: 150,
    bubbles: true,
    cancelable: true,
  })
  blocked.dispatchEvent(event)

  expect(event.defaultPrevented).toBe(false)
  expect(core.target).toBe(0)
})

test('nestedScroll plugin yields to nested scrollable elements', () => {
  const box = document.createElement('div')
  box.style.height = '200px'
  box.style.overflowY = 'auto'
  const inner = document.createElement('div')
  inner.style.height = '1000px'
  box.append(inner)
  content.append(box)

  core = createLenis({ plugins: [nestedScroll()] })

  const event = new WheelEvent('wheel', {
    deltaY: 100,
    bubbles: true,
    cancelable: true,
  })
  inner.dispatchEvent(event)

  expect(event.defaultPrevented).toBe(false)
  expect(core.target).toBe(0)
})

test('scrollTo plugin animates to selectors and supports duration + onComplete', async () => {
  const section = document.createElement('section')
  section.id = 'target-section'
  section.style.position = 'absolute'
  section.style.top = '800px'
  section.style.height = '100px'
  content.append(section)

  core = createLenis()
  let completed = false

  scrollTo(core, '#target-section', {
    duration: 0.15,
    onComplete: () => {
      completed = true
    },
  })

  await expect.poll(() => completed, { timeout: 5000 }).toBe(true)
  expect(Math.round(window.scrollY)).toBe(800)
})

test('anchors plugin intercepts same-page hash link clicks', async () => {
  const section = document.createElement('section')
  section.id = 'jump-here'
  section.style.position = 'absolute'
  section.style.top = '600px'
  section.style.height = '100px'
  const link = document.createElement('a')
  link.href = '#jump-here'
  link.textContent = 'Jump'
  content.append(link, section)

  core = createLenis({ plugins: [anchors({ duration: 0.15 })] })
  link.click()

  await expect
    .poll(() => Math.round(window.scrollY), { timeout: 5000 })
    .toBe(600)
})

test('infinite plugin wraps target modulo limit', () => {
  core = createLenis({ plugins: [infinite()] })
  const limit = core.limit
  expect(limit).toBeGreaterThan(0)

  const event = new WheelEvent('wheel', {
    deltaY: -100,
    bubbles: true,
    cancelable: true,
  })
  content.dispatchEvent(event)

  expect(core.target).toBe(limit - 100)
})

test('container and horizontal plugins scroll a custom horizontal wrapper', async () => {
  const wrapper = document.createElement('div')
  wrapper.style.width = '300px'
  wrapper.style.height = '200px'
  wrapper.style.overflowX = 'auto'
  const track = document.createElement('div')
  track.style.width = '2000px'
  track.style.height = '100px'
  wrapper.append(track)
  content.append(wrapper)

  core = createLenis({ plugins: [container(wrapper, track), horizontal()] })

  const event = new WheelEvent('wheel', {
    deltaY: 250,
    bubbles: true,
    cancelable: true,
  })
  track.dispatchEvent(event)

  expect(core.target).toBe(250)
  await expect
    .poll(() => Math.round(wrapper.scrollLeft), { timeout: 5000 })
    .toBe(250)
})
