import { afterEach, beforeEach, expect, test } from 'vitest'

import Lenis from '../../core/index'
import Snap from '../index'

let lenis: Lenis
let snap: Snap
let content: HTMLElement

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

// a ResizeObserver reports in the frame after the change
async function settle() {
  await nextFrame()
  await nextFrame()
}

function addBlock(top: number) {
  const block = document.createElement('div')
  block.style.cssText = `position: absolute; top: ${top}px; width: 200px; height: 200px`
  content.append(block)
  return block
}

// the SnapElement that Snap made for the element added last
const lastSnapElement = () => [...snap.elements.values()].at(-1)!

beforeEach(() => {
  content = document.createElement('div')
  content.style.cssText = 'position: relative; height: 5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
  lenis = new Lenis()
  snap = new Snap(lenis, { duration: 0.1 })
})

afterEach(() => {
  snap.destroy()
  lenis.destroy()
  content.remove()
})

test('a removed element is no longer a snap point', async () => {
  const remove = snap.add(addBlock(1000))
  snap.add(addBlock(2000))

  remove()
  // the first snap point is now the element that is left
  snap.goTo(0)

  await expect.poll(() => window.scrollY).toBe(2000)
})

test('a snap element follows the size of its element until it is removed', async () => {
  const block = addBlock(1000)
  const remove = snap.add(block)
  const snapElement = lastSnapElement()

  block.style.height = '300px'
  await expect.poll(() => snapElement.rect.height).toBe(300)

  remove()
  // a second call must not throw
  remove()
  block.style.height = '400px'
  await settle()

  expect(snapElement.rect.height).toBe(300)
})

test('removing a group stops each of its elements, a kept one continues', async () => {
  const keptBlock = addBlock(1000)
  snap.add(keptBlock)
  const kept = lastSnapElement()
  const groupBlocks = [addBlock(2000), addBlock(3000)]
  const remove = snap.add(groupBlocks)
  const group = [...snap.elements.values()].slice(-2)

  remove()
  for (const block of [keptBlock, ...groupBlocks]) block.style.height = '300px'

  await expect.poll(() => kept.rect.height).toBe(300)
  expect(group.map((snapElement) => snapElement.rect.height)).toEqual([
    200, 200,
  ])
})

test('destroy stops the elements that are still registered', async () => {
  const block = addBlock(1000)
  snap.add(block)
  const snapElement = lastSnapElement()

  block.style.height = '300px'
  await expect.poll(() => snapElement.rect.height).toBe(300)

  snap.destroy()
  block.style.height = '400px'
  await settle()

  expect(snapElement.rect.height).toBe(300)
})
