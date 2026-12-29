import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../index'

const root = document.documentElement

let lenis: Lenis
let wrapper: HTMLElement
let target: HTMLElement

beforeEach(() => {
  wrapper = document.createElement('div')
  const content = document.createElement('div')
  content.style.cssText = 'position: relative; width: 5000px; height: 5000px'
  target = document.createElement('div')
  target.style.cssText =
    'position: absolute; top: 2000px; left: 2500px; width: 100px; height: 100px'
  content.append(target)
  wrapper.append(content)
  document.body.style.margin = '0'
  document.body.append(wrapper)
  window.scrollTo(0, 0)
})

afterEach(() => {
  lenis.destroy()
  wrapper.remove()
  root.style.removeProperty('scroll-padding')
  window.scrollTo(0, 0)
})

test.for(['10%', '80px'])(
  'scrollTo an element on the page respects scroll-padding: %s',
  (padding) => {
    root.style.setProperty('scroll-padding', padding)
    target.scrollIntoView({ block: 'start' })
    const native = window.scrollY
    window.scrollTo(0, 0)
    lenis = new Lenis()

    lenis.scrollTo(target, { immediate: true })

    expect(native).toBeLessThan(2000)
    // the browser may round to a full pixel
    expect(Math.abs(window.scrollY - native)).toBeLessThanOrEqual(1)
  }
)

// width and height differ, so a mix-up of the axes gives a wrong position
test.for([
  { orientation: 'vertical', expected: 1960 },
  { orientation: 'horizontal', expected: 2470 },
] as const)(
  '$orientation: a percentage scroll-padding is relative to the wrapper',
  ({ orientation, expected }) => {
    wrapper.style.cssText =
      'width: 300px; height: 400px; overflow: hidden; scroll-padding: 10%'
    lenis = new Lenis({ wrapper, orientation })

    lenis.scrollTo(target, { immediate: true })

    expect(
      orientation === 'vertical' ? wrapper.scrollTop : wrapper.scrollLeft
    ).toBe(expected)
  }
)

test.for(['vertical', 'horizontal'] as const)(
  '%s: a percentage scroll-padding follows a wrapper that was just resized',
  (orientation) => {
    const position = () =>
      orientation === 'vertical' ? wrapper.scrollTop : wrapper.scrollLeft
    wrapper.style.cssText =
      'width: 300px; height: 400px; overflow: hidden; scroll-padding: 10%'
    lenis = new Lenis({ wrapper, orientation })
    wrapper.style.width = '150px'
    wrapper.style.height = '200px'
    target.scrollIntoView({ block: 'start', inline: 'start' })
    const native = position()
    wrapper.scrollTo(0, 0)

    lenis.scrollTo(target, { immediate: true })

    expect(Math.abs(position() - native)).toBeLessThanOrEqual(1)
  }
)

// `clientHeight` of the root is the height of the page without a doctype
test('a percentage scroll-padding is relative to the viewport without a doctype', async () => {
  lenis = new Lenis()
  const frame = document.createElement('iframe')
  frame.style.cssText = 'width: 300px; height: 400px; border: 0'
  // a `srcdoc` never needs a doctype, a blob does
  const html = `<html style="scroll-padding: 10%"><body style="margin: 0">
    <div style="height: 5000px; padding-top: 2000px"><p style="margin: 0">target</p></div>
    <script type="module">
      import Lenis from '${new URL('../index.ts', import.meta.url).href}'
      const lenis = new Lenis()
      lenis.scrollTo('p', { immediate: true })
      parent.postMessage({ mode: document.compatMode, scroll: scrollY }, '*')
    </script></body></html>`
  frame.src = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
  const message = new Promise<MessageEvent>((resolve) => {
    window.addEventListener('message', function listener(event) {
      if (event.source !== frame.contentWindow) return
      window.removeEventListener('message', listener)
      resolve(event)
    })
  })
  wrapper.append(frame)

  expect((await message).data).toEqual({ mode: 'BackCompat', scroll: 1960 })
})
