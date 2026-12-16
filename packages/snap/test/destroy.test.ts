import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../../core/index'
import Snap from '../index'

let lenis: Lenis
let snap: Snap
let content: HTMLElement

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

beforeEach(() => {
  content = document.createElement('div')
  content.style.cssText = 'position: relative; height: 5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
  lenis = new Lenis({ autoRaf: true })
  snap = new Snap(lenis, { type: 'mandatory', duration: 0.1, debounce: 50 })
})

afterEach(() => {
  snap.destroy()
  lenis.destroy()
  content.remove()
})

test('destroy cancels a snap that is waiting for its debounce', async () => {
  snap.add(0)
  snap.add(100)

  window.dispatchEvent(
    new WheelEvent('wheel', { deltaX: 0, deltaY: 60, cancelable: true })
  )
  snap.destroy()

  // the wheel scroll ends at 60, a pending snap would go to 100
  await expect.poll(() => lenis.isScrolling, { timeout: 3000 }).toBe(false)
  expect(window.scrollY).toBe(60)
})

test('a removed element is not measured again', async () => {
  const block = document.createElement('div')
  block.style.cssText =
    'position: absolute; top: 1000px; width: 200px; height: 200px'
  content.append(block)

  const remove = snap.addElement(block)
  const [snapElement] = [...snap.elements.values()]
  // the resize observer reports in the next frame and measures after 500ms
  await nextFrame()
  await nextFrame()

  remove()
  block.style.top = '1500px'
  await sleep(800)

  expect(snapElement!.rect.top).toBe(1000)
})

test('stop cancels a pending debounced snap across stop -> start', async () => {
  snap.add(0)
  snap.add(100)

  window.dispatchEvent(
    new WheelEvent('wheel', { deltaX: 0, deltaY: 60, cancelable: true })
  )
  snap.stop()
  snap.start()

  await sleep(150)
  await expect.poll(() => lenis.isScrolling, { timeout: 3000 }).toBe(false)
  expect(window.scrollY).toBe(60)
})

test('destroy mid-snap suppresses onSnapComplete', async () => {
  let completed = false
  snap.destroy()
  snap = new Snap(lenis, {
    type: 'mandatory',
    duration: 0.2,
    debounce: 50,
    onSnapComplete: () => {
      completed = true
    },
  })
  snap.add(0)
  snap.add(400)

  snap.goTo(1)
  snap.destroy()

  await sleep(300)
  expect(completed).toBe(false)
})
