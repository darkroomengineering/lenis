import { afterEach, beforeEach, expect, test } from 'vitest'
import type { DragOptions } from '../index'
import Lenis from '../index'
import { nextFrame } from './helpers'

// The `drag` option scrolls the page with a pressed mouse, like a finger does

const root = document.documentElement

let lenis: Lenis
let content: HTMLElement

function createLenis(options: DragOptions = {}) {
  lenis = new Lenis({ drag: { enabled: true, ...options } })
}

function pointer(
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  clientY: number,
  target: Element = content,
  init: PointerEventInit = {}
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      clientX: 100,
      clientY,
      pointerType: 'mouse',
      bubbles: true,
      cancelable: true,
      composed: true,
      ...init,
    })
  )
}

/** Press and move past the 4px threshold: from here on, a move scrolls */
function startDrag(clientY: number, target?: Element) {
  pointer('pointerdown', clientY + 10, target)
  pointer('pointermove', clientY, target)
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
  content.remove()
})

test('a drag does nothing by default', () => {
  lenis = new Lenis()

  startDrag(400)
  pointer('pointermove', 300)

  expect(lenis.targetScroll).toBe(0)
  expect(root.classList.contains('lenis-draggable')).toBe(false)
})

test('the page follows the pointer', async () => {
  createLenis()
  expect(root.classList.contains('lenis-draggable')).toBe(true)

  startDrag(400)
  expect(lenis.isDragging).toBe(true)
  expect(root.classList.contains('lenis-dragging')).toBe(true)
  // the distance of the threshold is not scrolled
  expect(lenis.targetScroll).toBe(0)

  pointer('pointermove', 350)
  expect(lenis.targetScroll).toBe(50)
  expect(lenis.isDrag).toBe(true)
  await expect.poll(() => window.scrollY).toBe(50)

  pointer('pointermove', 370)
  expect(lenis.targetScroll).toBe(30)

  pointer('pointerup', 370)
  expect(lenis.isDragging).toBe(false)
  expect(root.classList.contains('lenis-dragging')).toBe(false)
})

test('a release while moving flings the page', async () => {
  createLenis()
  startDrag(400)
  // the fling comes from the velocity of the last frame
  const moved = new Promise((resolve) => lenis.on('scroll', resolve))
  pointer('pointermove', 360)
  await moved

  pointer('pointerup', 360)

  expect(lenis.targetScroll).toBeGreaterThan(40)
  const target = lenis.targetScroll
  // each browser rounds a fractional position its own way
  await expect
    .poll(() => Math.abs(window.scrollY - target), { timeout: 5000 })
    .toBeLessThan(1)
})

test('a press that barely moves stays a click', () => {
  createLenis()
  let clicks = 0
  content.addEventListener('click', () => clicks++)

  pointer('pointerdown', 400)
  pointer('pointermove', 397)
  expect(lenis.isDragging).toBe(false)
  pointer('pointerup', 397)
  content.click()

  expect(clicks).toBe(1)
})

test('the click at the end of a drag is swallowed, the next one is not', async () => {
  createLenis()
  let clicks = 0
  content.addEventListener('click', () => clicks++)

  startDrag(400)
  pointer('pointermove', 350)
  pointer('pointerup', 350)
  content.click()
  expect(clicks).toBe(0)

  await nextFrame()
  content.click()
  expect(clicks).toBe(1)
})

test.for([
  { name: 'an input', html: '<input />' },
  { name: 'editable text', html: '<p contenteditable="true">text</p>' },
  { name: 'a draggable element', html: '<p draggable="true">text</p>' },
  { name: 'a prevented element', html: '<p data-lenis-prevent>text</p>' },
])('a press on $name does not drag the page', ({ html }) => {
  createLenis()
  content.innerHTML = html
  const target = content.firstElementChild!

  startDrag(400, target)
  pointer('pointermove', 300, target)

  expect(lenis.isDragging).toBe(false)
  expect(lenis.targetScroll).toBe(0)
})

test('only the main mouse button drags, and a touch pointer does not', () => {
  createLenis()

  for (const init of [{ button: 2 }, { pointerType: 'touch' }]) {
    pointer('pointerdown', 400, content, init)
    pointer('pointermove', 350, content, init)
    pointer('pointermove', 300, content, init)
    pointer('pointerup', 300, content, init)
  }

  expect(lenis.targetScroll).toBe(0)
})
