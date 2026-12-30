import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'
import type { LenisOptions } from '../index'

// `smoothKeyboard` turns the keys that scroll a page into Lenis scrolls. Every
// other key press, and every press that natively scrolls something else, has
// to reach the browser untouched (#518)

const instances: Lenis[] = []
let content: HTMLElement
let scroller: HTMLElement

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function createLenis(options: LenisOptions = {}) {
  const lenis = new Lenis({ autoRaf: true, smoothKeyboard: true, ...options })
  instances.push(lenis)
  return lenis
}

// What the browser sends for a key press. A scripted event has no default
// action, so `defaultPrevented` tells who would have scrolled: Lenis (true)
// or the browser (false)
function press(
  key: string,
  target: Element = document.body,
  init: KeyboardEventInit = {}
) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  })
  target.dispatchEvent(event)
  return event
}

function add<K extends keyof HTMLElementTagNameMap>(tag: K) {
  const element = document.createElement(tag)
  content.append(element)
  return element
}

beforeEach(() => {
  document.body.style.margin = '0'
  // A 200px tall scroller with 2000px of content, at the top of a 5000px page
  scroller = document.createElement('div')
  scroller.style.cssText = 'height: 200px; overflow: hidden auto'
  scroller.innerHTML = '<p style="height: 2000px; margin: 0">text</p>'
  content = document.createElement('div')
  content.style.height = '5000px'
  document.body.append(scroller, content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  for (const lenis of instances.splice(0)) lenis.destroy()
  scroller.remove()
  content.remove()
})

test('keys stay native by default', () => {
  const lenis = createLenis({ smoothKeyboard: false })

  expect(press('ArrowDown').defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)
})

test('an arrow key animates the page by 40px', async () => {
  const lenis = createLenis()
  const positions: number[] = []
  lenis.on('scroll', ({ scroll }) => positions.push(scroll))

  expect(press('ArrowDown').defaultPrevented).toBe(true)

  expect(lenis.targetScroll).toBe(40)
  expect(lenis.isScrolling).toBe('smooth')
  await expect.poll(() => window.scrollY, { timeout: 5000 }).toBe(40)
  // more than one step proves it animated instead of jumping
  expect(positions.filter((p) => p > 0 && p < 40).length).toBeGreaterThan(3)
})

test('a held key adds up', () => {
  const lenis = createLenis()

  for (let i = 0; i < 5; i++)
    press('ArrowDown', document.body, { repeat: i > 0 })

  expect(lenis.targetScroll).toBe(200)
})

test('Page Down, Space, Shift + Space, End and Home', () => {
  const lenis = createLenis()
  const page = window.innerHeight * 0.875

  press('PageDown')
  expect(lenis.targetScroll).toBe(page)
  press(' ')
  expect(lenis.targetScroll).toBe(page * 2)
  press(' ', document.body, { shiftKey: true })
  expect(lenis.targetScroll).toBe(page)
  press('PageUp')
  expect(lenis.targetScroll).toBe(0)
  press('End')
  expect(lenis.targetScroll).toBe(lenis.limit)
  press('Home')
  expect(lenis.targetScroll).toBe(0)
})

test('the keys of the other axis and the keys that do not scroll stay native', () => {
  const lenis = createLenis()

  for (const key of ['ArrowRight', 'ArrowLeft', 'Tab', 'Enter', 'a']) {
    expect(press(key).defaultPrevented).toBe(false)
  }
  expect(lenis.targetScroll).toBe(0)
})

test('a horizontal page scrolls with every arrow', () => {
  content.style.width = '5000px'
  const lenis = createLenis({ orientation: 'horizontal' })

  press('ArrowRight')
  expect(lenis.targetScroll).toBe(40)
  press('ArrowDown')
  expect(lenis.targetScroll).toBe(80)
  press('PageDown')
  expect(lenis.targetScroll).toBe(80 + window.innerWidth * 0.875)

  content.style.width = ''
})

test('shortcuts and text selection stay native', () => {
  const lenis = createLenis()

  for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey']) {
    expect(
      press('ArrowDown', document.body, { [modifier]: true }).defaultPrevented
    ).toBe(false)
  }
  expect(
    press('ArrowDown', document.body, { isComposing: true }).defaultPrevented
  ).toBe(false)
  expect(lenis.targetScroll).toBe(0)
})

test('a key the page already handled is left alone', () => {
  const lenis = createLenis()
  const slider = add('div')
  slider.addEventListener('keydown', (event) => event.preventDefault())

  press('ArrowDown', slider)

  expect(lenis.targetScroll).toBe(0)
})

test('form fields, editable text and media keep their keys', () => {
  const lenis = createLenis()
  const editable = add('div')
  editable.contentEditable = 'true'

  for (const element of [
    add('input'),
    add('textarea'),
    add('select'),
    add('video'),
    editable,
  ]) {
    for (const key of ['ArrowDown', ' ', 'Home', 'End', 'PageDown']) {
      expect(press(key, element).defaultPrevented).toBe(false)
    }
  }
  expect(lenis.targetScroll).toBe(0)
})

test('Space presses a button, an arrow on a button scrolls', () => {
  const lenis = createLenis()
  const button = add('button')
  const summary = add('summary')
  const link = add('a')

  expect(press(' ', button).defaultPrevented).toBe(false)
  expect(press(' ', summary).defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)

  expect(press('ArrowDown', button).defaultPrevented).toBe(true)
  expect(lenis.targetScroll).toBe(40)
  // Space on a link scrolls the page natively too
  expect(press(' ', link).defaultPrevented).toBe(true)
})

test('an input that Space presses scrolls with the other keys', () => {
  const lenis = createLenis()
  const checkbox = add('input')
  checkbox.type = 'checkbox'
  const submit = add('input')
  submit.type = 'submit'
  const radio = add('input')
  radio.type = 'radio'

  expect(press(' ', checkbox).defaultPrevented).toBe(false)
  expect(press(' ', submit).defaultPrevented).toBe(false)
  // arrows move between the radios of a group
  expect(press('ArrowDown', radio).defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)

  expect(press('ArrowDown', checkbox).defaultPrevented).toBe(true)
  expect(press('ArrowDown', submit).defaultPrevented).toBe(true)
  expect(lenis.targetScroll).toBe(80)
})

test('a field inside a shadow root keeps its keys, open or closed', () => {
  const lenis = createLenis()

  for (const mode of ['open', 'closed'] as const) {
    const host = add(`keyboard-test-${mode}` as 'div')
    const input = document.createElement('input')
    host.attachShadow({ mode }).append(input)

    // what a closed root shows the page: the event comes from the host
    for (const key of ['ArrowDown', ' ', 'Home']) {
      expect(press(key, input).defaultPrevented).toBe(false)
    }
  }
  expect(lenis.targetScroll).toBe(0)
})

test('a listener added to window after Lenis handles its key first', () => {
  const lenis = createLenis()
  // a slider that owns the down arrow
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') event.preventDefault()
  }
  window.addEventListener('keydown', onKeyDown)

  press('ArrowDown')
  expect(lenis.targetScroll).toBe(0)
  // the keys it leaves alone still scroll
  press('PageDown')
  expect(lenis.targetScroll).toBe(window.innerHeight * 0.875)

  window.removeEventListener('keydown', onKeyDown)
})

test('infinite: Home and End stay within the lap the scroll is on', () => {
  const lenis = createLenis({ infinite: true })
  const { limit } = lenis

  // a scroll in flight, more than two laps in
  lenis.scrollTo(limit * 2 + 500, { programmatic: false })
  expect(lenis.targetScroll).toBe(limit * 2 + 500)

  press('Home')
  expect(lenis.targetScroll).toBe(limit * 2)

  lenis.scrollTo(limit * 2 + 500, { programmatic: false })
  press('End')
  expect(lenis.targetScroll).toBe(limit * 3)
})

test('infinite: Home and End do nothing when there is nothing to scroll', () => {
  scroller.remove()
  content.style.height = '10px'
  const lenis = createLenis({ infinite: true })
  expect(lenis.limit).toBe(0)

  press('Home')
  expect(lenis.targetScroll).toBe(0)

  press('End')
  expect(lenis.targetScroll).toBe(0)
})

test('a focused nested scroller keeps its keys until it reaches its end', () => {
  const lenis = createLenis()
  scroller.tabIndex = 0

  expect(press('ArrowDown', scroller).defaultPrevented).toBe(false)
  expect(press('ArrowDown', scroller.firstElementChild!).defaultPrevented).toBe(
    false
  )
  expect(lenis.targetScroll).toBe(0)

  // at its end the browser hands the key to the page
  scroller.scrollTop = 1800
  expect(press('ArrowDown', scroller).defaultPrevented).toBe(true)
  expect(lenis.targetScroll).toBe(40)
})

test('with nothing focused, keys go to the scroller last pressed', () => {
  const lenis = createLenis()
  const pointerdown = () =>
    new PointerEvent('pointerdown', { bubbles: true, composed: true })

  scroller.firstElementChild!.dispatchEvent(pointerdown())
  expect(press('ArrowDown').defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)

  content.dispatchEvent(pointerdown())
  expect(press('ArrowDown').defaultPrevented).toBe(true)
  expect(lenis.targetScroll).toBe(40)
})

test('data-lenis-prevent and data-lenis-prevent-keyboard keep keys native', () => {
  const lenis = createLenis()
  const a = add('div')
  a.setAttribute('data-lenis-prevent', '')
  const b = add('div')
  b.setAttribute('data-lenis-prevent-keyboard', '')
  const c = add('div')
  c.setAttribute('data-lenis-prevent-wheel', '')

  expect(press('ArrowDown', a).defaultPrevented).toBe(false)
  expect(press('ArrowDown', b).defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)
  expect(press('ArrowDown', c).defaultPrevented).toBe(true)
})

test('the virtualScroll option can refuse a key', () => {
  const lenis = createLenis({
    virtualScroll: ({ event }) => !(event instanceof KeyboardEvent),
  })

  expect(press('ArrowDown').defaultPrevented).toBe(false)
  expect(lenis.targetScroll).toBe(0)
})

test('stop() and lock() block the keys', async () => {
  const lenis = createLenis()

  lenis.lock()
  expect(press('ArrowDown').defaultPrevented).toBe(true)
  expect(lenis.targetScroll).toBe(0)
  lenis.unlock()

  lenis.stop()
  expect(press('ArrowDown').defaultPrevented).toBe(true)
  lenis.start()
  await wait(100)

  expect(window.scrollY).toBe(0)
})

test('an instance on an element takes the keys of what it contains', () => {
  const page = createLenis()
  const inner = createLenis({
    wrapper: scroller,
    content: scroller.firstElementChild as HTMLElement,
  })
  scroller.tabIndex = 0

  expect(press('ArrowDown', scroller).defaultPrevented).toBe(true)
  expect(inner.targetScroll).toBe(40)
  expect(page.targetScroll).toBe(0)

  // focus elsewhere: the page scrolls, the element does not
  press('ArrowDown', add('div'))
  expect(inner.targetScroll).toBe(40)
  expect(page.targetScroll).toBe(40)
})

test('an outward key reaches the page when the inner instance was created first', () => {
  const inner = createLenis({
    wrapper: scroller,
    content: scroller.firstElementChild as HTMLElement,
  })
  const page = createLenis()
  scroller.tabIndex = 0

  inner.scrollTo(inner.limit, { immediate: true })
  expect(press('ArrowDown', scroller).defaultPrevented).toBe(true)
  expect(inner.targetScroll).toBe(1800)
  expect(page.targetScroll).toBe(40)

  // An inward key moves only the inner scroller.
  expect(press('ArrowUp', scroller).defaultPrevented).toBe(true)
  expect(inner.targetScroll).toBe(1760)
  expect(page.targetScroll).toBe(40)

  inner.scrollTo(0, { immediate: true })
  page.scrollTo(200, { immediate: true })
  expect(press('ArrowUp', scroller).defaultPrevented).toBe(true)
  expect(inner.targetScroll).toBe(0)
  expect(page.targetScroll).toBe(160)
})

test('a rapid reversal before the inner animation starts does not scroll the page', () => {
  const inner = createLenis({
    wrapper: scroller,
    content: scroller.firstElementChild as HTMLElement,
  })
  const page = createLenis()
  page.scrollTo(200, { immediate: true })

  press('ArrowDown', scroller)
  expect(inner.animatedScroll).toBe(0)
  expect(inner.targetScroll).toBe(40)
  expect(press('ArrowUp', scroller).defaultPrevented).toBe(true)
  expect(inner.targetScroll).toBe(0)
  expect(page.targetScroll).toBe(200)
})

test('an outward key stays native when only the inner instance handles keys', () => {
  const inner = createLenis({
    wrapper: scroller,
    content: scroller.firstElementChild as HTMLElement,
  })
  inner.scrollTo(inner.limit, { immediate: true })

  expect(press('ArrowDown', scroller).defaultPrevented).toBe(false)
  expect(inner.targetScroll).toBe(1800)
})

test.for(['contain', 'none'] as const)(
  'an inner instance with CSS overscroll-behavior: %s blocks an outward key',
  (behavior) => {
    const inner = createLenis({
      wrapper: scroller,
      content: scroller.firstElementChild as HTMLElement,
    })
    const page = createLenis()
    scroller.style.overscrollBehaviorY = behavior
    inner.scrollTo(inner.limit, { immediate: true })

    expect(press('ArrowDown', scroller).defaultPrevented).toBe(true)
    expect(inner.targetScroll).toBe(1800)
    expect(page.targetScroll).toBe(0)
  }
)

test('an inner instance with overscroll disabled blocks an outward key', () => {
  const inner = createLenis({
    wrapper: scroller,
    content: scroller.firstElementChild as HTMLElement,
    overscroll: false,
  })
  const page = createLenis()
  inner.scrollTo(inner.limit, { immediate: true })

  expect(press('ArrowDown', scroller).defaultPrevented).toBe(true)
  expect(inner.targetScroll).toBe(1800)
  expect(page.targetScroll).toBe(0)
})

test('destroy() gives the keys back', () => {
  const lenis = createLenis()
  lenis.destroy()

  expect(press('ArrowDown').defaultPrevented).toBe(false)
})
