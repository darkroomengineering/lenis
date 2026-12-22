import { afterEach, beforeEach, expect, test } from 'vitest'

import { nextFrame } from '../../core/test/helpers'
import LenisSync from '../index'

// lenis/sync keeps the scroll native and moves the content itself, in the same
// frame. The wrapper and the content are always at the same position.

const root = document.documentElement
const { body } = document

let lenis: LenisSync | undefined
let page: HTMLElement
let panel: HTMLElement
let content: HTMLElement

function syncPanel() {
  lenis = new LenisSync({ wrapper: panel, content })
  return lenis
}

beforeEach(() => {
  body.style.margin = '0'
  page = document.createElement('div')
  page.style.height = '3000px'
  panel = document.createElement('div')
  panel.style.cssText = 'width: 300px; height: 200px; overflow: auto'
  content = document.createElement('div')
  content.innerHTML =
    '<div style="height: 1200px"></div><p id="target" style="height: 800px; margin: 0"></p>'
  panel.append(content)
  body.append(panel, page)
})

afterEach(() => {
  lenis?.destroy()
  lenis = undefined
  panel.remove()
  page.remove()
  window.scrollTo(0, 0)
})

test('the page: a native scroll moves the content along, and destroy() restores the page', async () => {
  const bodyStyle = body.style.cssText
  lenis = new LenisSync()
  expect(getComputedStyle(body).position).toBe('sticky')
  expect(lenis.limit).toBe(3200 - body.clientHeight)

  window.scrollTo(0, 500)

  await expect.poll(() => lenis!.scroll).toBe(500)
  expect(body.scrollTop).toBe(500)
  expect(lenis.progress).toBeCloseTo(500 / lenis.limit)

  lenis.destroy()
  expect(body.style.cssText).toBe(bodyStyle)
  expect(root.style.height).toBe('')
  expect(root.style.overflow).toBe('')
})

test('a panel: a native scroll moves the content along', async () => {
  syncPanel()
  expect(lenis!.limit).toBe(1800)
  // the wrapper has the range of its content
  expect(panel.scrollHeight - panel.clientHeight).toBe(1800)
  const scrolls: { scroll: number; velocity: number; direction: number }[] = []
  lenis!.on('scroll', ({ scroll, velocity, direction }) =>
    scrolls.push({ scroll, velocity, direction })
  )

  panel.scrollTop = 300

  // moving, then at rest
  await expect
    .poll(() => scrolls)
    .toEqual([
      { scroll: 300, velocity: 300, direction: 1 },
      { scroll: 300, velocity: 0, direction: 0 },
    ])
  expect(content.scrollTop).toBe(300)
})

test('scrollTo jumps to a number, a keyword, a selector or an element', () => {
  syncPanel()
  const land = (to: Parameters<LenisSync['scrollTo']>[0], offset?: number) => {
    lenis!.scrollTo(to, { offset })
    expect(content.scrollTop).toBe(panel.scrollTop)
    return panel.scrollTop
  }

  expect(land(400)).toBe(400)
  expect(land('bottom')).toBe(1800)
  expect(land('top')).toBe(0)
  expect(land('#target')).toBe(1200)
  expect(land('#target', -200)).toBe(1000)
  expect(land({ y: 50 })).toBe(50)
  expect(land(99999)).toBe(1800)
})

test('a scroll the browser applies to the content brings the wrapper along', async () => {
  syncPanel()

  // as for a focused field or find-in-page
  content.scrollTop = 700

  await expect.poll(() => panel.scrollTop).toBe(700)
  expect(lenis!.scroll).toBe(700)
})

test('the range follows the content', async () => {
  syncPanel()

  content.append(document.createElement('div'))
  ;(content.lastElementChild as HTMLElement).style.height = '500px'

  await expect.poll(() => panel.scrollHeight - panel.clientHeight).toBe(2300)
  expect(lenis!.limit).toBe(2300)
})

test.for([
  undefined,
  { autoResize: false },
])('limit is always fresh, with dimensions: %o', async (dimensions) => {
  lenis = new LenisSync({ wrapper: panel, content, dimensions })
  expect(lenis.limit).toBe(1800)

  content.append(document.createElement('div'))
  ;(content.lastElementChild as HTMLElement).style.height = '500px'
  await nextFrame()
  await nextFrame()

  expect(lenis.limit).toBe(2300)
})

test('destroy() restores the panel', async () => {
  content.style.position = 'relative'
  syncPanel()
  expect(panel.childElementCount).toBe(2)

  lenis!.destroy()

  expect(panel.childElementCount).toBe(1)
  expect(content.style.cssText).toBe('position: relative;')
  panel.scrollTop = 100
  await nextFrame()
  await nextFrame()
  expect(content.scrollTop).toBe(0)
})

test('a content that is not the child of its wrapper is refused', () => {
  expect(() => new LenisSync({ wrapper: panel })).toThrow('pass `content`')
  expect(() => new LenisSync({ wrapper: panel, content: page })).toThrow(
    'pass `content`'
  )
  expect(() => new LenisSync({ content: page })).toThrow('content is body')
})
