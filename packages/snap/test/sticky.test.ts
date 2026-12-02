import { afterEach, beforeEach, expect, test } from 'vite-plus/test'

import Lenis from '../../core/index'
import Snap from '../index'

let lenis: Lenis
let snap: Snap
let content: HTMLElement

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

function add(parent: HTMLElement, style: string) {
  const element = document.createElement('div')
  element.style.cssText = style
  parent.append(element)
  return element
}

beforeEach(() => {
  content = document.createElement('div')
  content.style.cssText = 'position: relative; height: 5000px'
  document.body.style.margin = '0'
  document.body.append(content)
  window.scrollTo(0, 0)
  lenis = new Lenis()
  snap = new Snap(lenis)
})

afterEach(() => {
  snap.destroy()
  lenis.destroy()
  content.remove()
})

test('an element inside a sticky ancestor leaves the ancestor sticky', () => {
  const sticky = add(content, 'position: sticky; top: 0; height: 300px')
  const child = add(sticky, 'height: 100px')

  snap.addElement(child)

  expect(getComputedStyle(sticky).position).toBe('sticky')
})

test('a sticky element leaves its own position as it was', () => {
  const sticky = add(content, 'position: sticky; top: 0; height: 100px')

  snap.addElement(sticky)

  expect(getComputedStyle(sticky).position).toBe('sticky')
})

test('a sticky ancestor does not move the snap point of its element', async () => {
  add(content, 'height: 1000px')
  const sticky = add(content, 'position: sticky; top: 0; height: 300px')
  const child = add(sticky, 'height: 100px')

  window.scrollTo(0, 1500)
  await nextFrame()
  // the ancestor is stuck to the top of the viewport
  expect(sticky.getBoundingClientRect().top).toBe(0)

  snap.addElement(child)
  const [snapElement] = [...snap.elements.values()]

  // where it sits in the page without the sticky offset
  expect(snapElement!.rect.top).toBe(1000)
})
