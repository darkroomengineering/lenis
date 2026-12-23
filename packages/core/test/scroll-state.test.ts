import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vite-plus/test'

import Lenis from '../index'
import { wheel } from './helpers'

// `@container scroll-state(scrolled: …)` follows the direction of the last
// relative scroll, and Lenis writes its frames as absolute ones (#596)

let lenis: Lenis | undefined
let scroller: HTMLElement
let probe: HTMLElement
let style: HTMLStyleElement

const hasScrollState = CSS.supports('container-type', 'scroll-state')

/** A 300x200 scroller with 3000px of content, whose probe reads the query */
function mount(orientation: 'vertical' | 'horizontal' = 'vertical') {
  const isHorizontal = orientation === 'horizontal'
  scroller.style.overflow = isHorizontal ? 'auto hidden' : 'hidden auto'
  const content = scroller.firstElementChild as HTMLElement
  content.style.width = isHorizontal ? '3000px' : '100%'
  content.style.height = isHorizontal ? '100%' : '3000px'
  return { wrapper: scroller, content, orientation, autoRaf: true }
}

const scrolled = () => getComputedStyle(probe).getPropertyValue('--scrolled')

/** The query on every frame until the scroll has ended */
async function record() {
  const values: string[] = []
  do {
    // the query is updated after the frame's callbacks
    await new Promise((resolve) => requestAnimationFrame(resolve))
    values.push(scrolled())
  } while (lenis!.isScrolling)
  await new Promise((resolve) => requestAnimationFrame(resolve))
  values.push(scrolled())
  return values
}

beforeEach(() => {
  style = document.createElement('style')
  style.textContent = `
    #scroller { container-type: scroll-state; width: 300px; height: 200px }
    #probe { --scrolled: none }
    @container scroll-state(scrolled: block-end) { #probe { --scrolled: block-end } }
    @container scroll-state(scrolled: block-start) { #probe { --scrolled: block-start } }
    @container scroll-state(scrolled: inline-end) { #probe { --scrolled: inline-end } }
    @container scroll-state(scrolled: inline-start) { #probe { --scrolled: inline-start } }
  `
  scroller = document.createElement('div')
  scroller.id = 'scroller'
  scroller.innerHTML = '<div><div id="probe"></div></div>'
  document.head.append(style)
  document.body.append(scroller)
  probe = scroller.querySelector('#probe')!
})

afterEach(() => {
  vi.restoreAllMocks()
  lenis?.destroy()
  lenis = undefined
  scroller.remove()
  style.remove()
})

describe.runIf(hasScrollState)('with scroll-state queries', () => {
  test('a wheel sets the direction', async () => {
    lenis = new Lenis(mount())

    await wheel(scroller, { y: 300 })
    await record()
    expect(scroller.scrollTop).toBe(300)
    expect(scrolled()).toBe('block-end')

    await wheel(scroller, { y: -100 })
    await record()
    expect(scroller.scrollTop).toBe(200)
    expect(scrolled()).toBe('block-start')
  })

  test('a wheel sets the direction of a horizontal scroller', async () => {
    lenis = new Lenis(mount('horizontal'))

    await wheel(scroller, { x: 300 })
    await record()
    expect(scroller.scrollLeft).toBe(300)
    expect(scrolled()).toBe('inline-end')

    await wheel(scroller, { x: -100 })
    await record()
    expect(scrolled()).toBe('inline-start')
  })

  test('scrollTo() leaves the direction alone, like the native one', async () => {
    lenis = new Lenis(mount())

    lenis.scrollTo(300, { duration: 0.1 })
    await record()
    expect(scroller.scrollTop).toBe(300)
    expect(scrolled()).toBe('none')

    await wheel(scroller, { y: 100 })
    await record()
    lenis.scrollTo(0, { immediate: true })
    await record()
    expect(scroller.scrollTop).toBe(0)
    expect(scrolled()).toBe('block-end')
  })

  test('an infinite scroll keeps its direction where it wraps', async () => {
    lenis = new Lenis({ ...mount(), infinite: true })
    const { limit } = lenis
    lenis.scrollTo(limit - 100, { immediate: true })

    await wheel(scroller, { y: 300 })
    // the frame of the first write
    await expect.poll(scrolled).toBe('block-end')
    const values = await record()

    expect(scroller.scrollTop).toBe(200)
    expect(new Set(values)).toEqual(new Set(['block-end']))
  })

  test('the position does not depend on what the browser reports', async () => {
    lenis = new Lenis(mount())
    const positions: number[] = []
    lenis.on('scroll', ({ scroll }) => {
      positions.push(scroller.scrollTop - scroll)
    })
    // iOS can report the position of the frame before (#601)
    vi.spyOn(lenis, 'actualScroll', 'get').mockImplementation(() =>
      Math.max(0, scroller.scrollTop - 20)
    )

    await wheel(scroller, { y: 300 })
    await expect.poll(() => positions.length).toBeGreaterThan(5)

    expect(Math.max(...positions.map(Math.abs))).toBeLessThanOrEqual(1)
  })
})

test('only browsers with scroll-state queries get the relative write', async () => {
  lenis = new Lenis(mount())
  const scrollBy = vi.spyOn(scroller, 'scrollBy')

  await wheel(scroller, { y: 300 })
  await expect.poll(() => scroller.scrollTop, { timeout: 5000 }).toBe(300)

  expect(scrollBy.mock.calls.length > 0).toBe(hasScrollState)
})
