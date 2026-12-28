import { afterEach, beforeEach, expect, test } from 'vitest'
import type { LenisOptions } from '../../core/index'
import Lenis from '../../core/index'
import type { SnapOptions } from '../index'
import Snap from '../index'

// What `snap.add()` accepts, and where each target ends up on the page

const root = document.documentElement

let lenis: Lenis
let snap: Snap
let content: HTMLElement

function setup(options: SnapOptions = {}, lenisOptions: LenisOptions = {}) {
  lenis = new Lenis(lenisOptions)
  snap = new Snap(lenis, { duration: 0.05, ...options })
}

function addBlock(style: string) {
  const block = document.createElement('div')
  block.style.cssText = `position: absolute; ${style}`
  content.append(block)
  return block
}

/** Go to each target in order and return where the page lands */
async function positions(count: number) {
  const landed: { x: number; y: number }[] = []
  for (let index = 0; index < count; index++) {
    const complete = new Promise<void>((resolve) => {
      const off = snap.on('complete', () => {
        off()
        resolve()
      })
    })
    snap.goTo(index)
    await complete
    landed.push({ x: window.scrollX, y: window.scrollY })
  }
  return landed
}

const vertical = async (count: number) =>
  (await positions(count)).map(({ y }) => y)

beforeEach(() => {
  content = document.createElement('div')
  content.style.cssText = 'position: relative; width: 5000px; height: 5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
})

afterEach(() => {
  snap.destroy()
  lenis.destroy()
  root.style.removeProperty('scroll-padding-top')
  content.remove()
  window.scrollTo(0, 0)
})

test('targets are sorted by position, whatever the order they were added in', async () => {
  setup()
  snap.add(900)
  snap.add(addBlock('top: 600px; width: 100px; height: 100px'))
  snap.add(300)

  expect(await vertical(3)).toEqual([300, 600, 900])
})

test('a list of elements and a list of aligns add one target each', async () => {
  setup()
  const { clientHeight } = root
  const blocks = [1000, 3000].map((top) =>
    addBlock(`top: ${top}px; width: 100px; height: 1500px`)
  )
  const remove = snap.add(blocks, { align: ['start', 'end'] })

  expect(await vertical(4)).toEqual([
    1000,
    2500 - clientHeight,
    3000,
    4500 - clientHeight,
  ])

  remove()
  expect(snap.elements.size).toBe(0)
})

test('a number is a horizontal position on a horizontal page', async () => {
  setup({}, { orientation: 'horizontal' })
  snap.add(700)

  expect(await positions(1)).toEqual([{ x: 700, y: 0 }])
})

test('on a page that scrolls both ways, a target is a point', async () => {
  setup({}, { orientation: 'both' })
  snap.add({ x: 100, y: 900 })
  snap.add(addBlock('left: 500px; top: 700px; width: 100px; height: 100px'))
  snap.add(addBlock('left: 1000px; top: 1200px; width: 100px; height: 100px'), {
    align: { x: 'start' },
  })

  expect(await positions(3)).toEqual([
    { x: 100, y: 900 },
    { x: 500, y: 700 },
    // an axis without an align stays where it is
    { x: 1000, y: 700 },
  ])
})

test('scroll-margin and scroll-padding move the target of an element', async () => {
  root.style.scrollPaddingTop = '50px'
  setup()
  const block = addBlock('top: 1000px; width: 100px; height: 100px')
  block.style.scrollMarginTop = '30px'
  snap.add(block)

  expect(await vertical(1)).toEqual([920])
})

test('an element in a wrapper with a border lines up inside it', async () => {
  const wrapper = document.createElement('div')
  wrapper.style.cssText =
    'position: fixed; top: 40px; width: 300px; height: 300px; overflow: auto; border: 20px solid'
  wrapper.innerHTML = '<div style="position: relative; height: 3000px"></div>'
  const block = addBlock('top: 1000px; width: 100px; height: 100px')
  wrapper.firstElementChild!.append(block)
  content.append(wrapper)
  setup({}, { wrapper })
  snap.add(block)

  await positions(1)

  expect(wrapper.scrollTop).toBe(1000)
})

test('start and complete describe the target, and onSnap is its own callback', async () => {
  setup()
  const events: [string, unknown][] = []
  snap.on('start', (item) => events.push(['start', item]))
  snap.on('complete', (item) => events.push(['complete', item]))
  snap.add(300)
  snap.add(600, {
    lock: true,
    duration: 0.1,
    onSnap: (item) => events.push(['onSnap', item]),
  })

  await positions(2)

  const locked = { index: 1, y: 600, lock: true }
  expect(events).toEqual([
    ['start', { index: 0, y: 300 }],
    ['complete', { index: 0, y: 300 }],
    ['start', locked],
    ['complete', locked],
    ['onSnap', locked],
  ])
})

test('next() and previous() stop at the ends', async () => {
  setup()
  snap.add(300)
  snap.add(600)

  snap.next()
  await expect.poll(() => window.scrollY).toBe(300)
  snap.next()
  await expect.poll(() => window.scrollY).toBe(600)
  snap.next()
  expect(snap.currentSnapIndex).toBe(1)
  snap.previous()
  await expect.poll(() => window.scrollY).toBe(300)
  snap.previous()
  expect(snap.currentSnapIndex).toBe(0)
})

test('infinite: next() wraps from the last target to the first', async () => {
  setup({}, { infinite: true })
  snap.add(300)
  snap.add(600)
  await positions(2)

  snap.next()

  expect(snap.currentSnapIndex).toBe(0)
  await expect.poll(() => window.scrollY).toBe(300)
})

test('infinite: next() and previous() skip the end, the same place as the start', async () => {
  setup({}, { infinite: true })
  const { maxScroll } = lenis
  for (const point of [0, 1000, 2000, maxScroll]) snap.add(point)

  snap.previous()
  await expect.poll(() => window.scrollY).toBe(2000)
  await expect.poll(() => lenis.isScrolling).toBe(false)

  snap.next()
  await expect.poll(() => window.scrollY).toBe(0)
  await expect.poll(() => lenis.isScrolling).toBe(false)

  snap.next()
  await expect.poll(() => window.scrollY).toBe(1000)
})

test('2D: next() goes through a grid from a point the page is close to', async () => {
  setup({}, { orientation: 'both' })
  for (const x of [0, 800]) for (const y of [0, 600]) snap.add({ x, y })
  const position = () => [window.scrollX, window.scrollY]

  // a bit off the first point
  window.scrollTo(10, 20)
  await expect.poll(() => [lenis.x.scroll, lenis.y.scroll]).toEqual([10, 20])

  snap.next()
  await expect.poll(position).toEqual([0, 600])
  snap.next()
  await expect.poll(position).toEqual([800, 0])
  snap.previous()
  await expect.poll(position).toEqual([0, 600])
})
