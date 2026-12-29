import {
  act,
  createElement,
  createRef,
  useContext,
  useLayoutEffect,
} from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'

import {
  LenisContext,
  type LenisContextValue,
  type LenisRef,
  ReactLenis,
} from '../index'

let root: Root
let container: HTMLElement
let context: LenisContextValue
let calls: string[]
const ref = createRef<LenisRef>()

function Context() {
  const value = useContext(LenisContext)!
  useLayoutEffect(() => {
    context = value
  })
  return null
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  calls = []
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      createElement(
        ReactLenis,
        { ref, options: { autoRaf: false } },
        createElement(Context)
      )
    )
  })
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

test('a callback removed while scrolling is not called', () => {
  const removed = () => calls.push('removed')
  context.addCallback(() => {
    calls.push('first')
    context.removeCallback(removed)
  }, 0)
  context.addCallback(removed, 1)
  context.addCallback(() => calls.push('last'), 2)

  ref.current!.lenis!.resize()
  expect(calls).toEqual(['first', 'last'])
})

test('a callback added while scrolling waits for the next scroll', () => {
  context.addCallback(() => {
    calls.push('first')
    if (calls.length === 1) {
      context.addCallback(() => calls.push('added'), -1)
    }
  }, 0)

  ref.current!.lenis!.resize()
  expect(calls).toEqual(['first'])

  ref.current!.lenis!.resize()
  expect(calls).toEqual(['first', 'added', 'first'])
})
