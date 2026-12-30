import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../../core/index'
import Snap from '../index'

// a scroll container that is not at the top left of the page
let lenis: Lenis
let snap: Snap
let wrapper: HTMLElement
let content: HTMLElement
let sections: HTMLElement[]

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

beforeEach(() => {
  document.body.style.margin = '0'
  wrapper = document.createElement('div')
  wrapper.style.cssText =
    'margin: 100px 0 0 50px; width: 200px; height: 300px; overflow: auto'
  content = document.createElement('div')
  sections = [0, 1, 2, 3].map(() => {
    const section = document.createElement('div')
    section.style.height = '200px'
    content.append(section)
    return section
  })
  wrapper.append(content)
  document.body.append(wrapper)
  window.scrollTo(0, 0)
  lenis = new Lenis({ autoRaf: true, wrapper, content })
  snap = new Snap(lenis, { duration: 0.1 })
})

afterEach(() => {
  snap.destroy()
  lenis.destroy()
  wrapper.remove()
})

test.each([
  ['start', 200],
  ['center', 150],
  ['end', 100],
])(
  'align %s is measured against the wrapper',
  async (align: string, expected: number) => {
    snap.addElement(sections[1]!, { align })
    snap.goTo(0)

    await expect.poll(() => wrapper.scrollTop).toBe(expected)
  }
)

test('the snap point does not depend on how far the wrapper has scrolled', async () => {
  wrapper.scrollTop = 120
  snap.addElement(sections[2]!)
  snap.goTo(0)

  await expect.poll(() => wrapper.scrollTop).toBe(400)
})

test('ignoreTransform measures against the wrapper too', async () => {
  snap.addElement(sections[1]!, { ignoreTransform: true })
  snap.goTo(0)

  await expect.poll(() => wrapper.scrollTop).toBe(200)
})

// like an image that loads: the wrapper and the page keep their size
test('snap points follow content that changes height above them', async () => {
  snap.addElement(sections[2]!)
  const [element] = snap.elements.values()
  expect(element!.rect.top).toBe(400)
  // the resize observer always reports once, and measures 500ms later
  await sleep(800)

  sections[0]!.style.height = '350px'
  await expect.poll(() => element!.rect.top, { timeout: 3000 }).toBe(550)

  snap.goTo(0)
  await expect.poll(() => wrapper.scrollTop).toBe(550)
})

// a positioned wrapper is the offset parent of the sections, a static one is not
test.each(['static', 'relative'])(
  'ignoreTransform leaves the border of a %s wrapper out',
  async (position: string) => {
    wrapper.style.position = position
    wrapper.style.border = '20px solid'
    snap.addElement(sections[1]!, { ignoreTransform: true })
    snap.goTo(0)

    await expect.poll(() => wrapper.scrollTop).toBe(200)
  }
)

test.each(['static', 'relative'])(
  'ignoreTransform leaves the border of a horizontal %s wrapper out',
  async (position: string) => {
    snap.destroy()
    lenis.destroy()
    wrapper.style.position = position
    wrapper.style.border = '20px solid'
    content.style.cssText = 'display: flex; width: max-content'
    for (const section of sections) section.style.width = '150px'
    lenis = new Lenis({
      autoRaf: true,
      wrapper,
      content,
      orientation: 'horizontal',
    })
    snap = new Snap(lenis, { duration: 0.1 })
    snap.addElement(sections[1]!, { ignoreTransform: true })
    snap.goTo(0)

    await expect.poll(() => wrapper.scrollLeft).toBe(150)
  }
)
