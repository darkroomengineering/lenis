import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { ReactLenis } from '../../../react/index'
import type Snap from '../../index'
import type { SnapElementOptions } from '../../index'
import { ReactLenisSnap, useSnap, useSnapAdd } from '..'

let root: Root
let container: HTMLElement
let snap: Snap | undefined

const render = (node: ReactNode) => act(async () => root.render(node))

function Reader() {
  snap = useSnap()
  return null
}

function Slide({
  top,
  options,
}: {
  top: number
  options?: SnapElementOptions
}) {
  const ref = useSnapAdd(options)
  return (
    <section
      ref={ref}
      style={{ position: 'absolute', top, width: 100, height: 100 }}
    />
  )
}

const page = (children: ReactNode) => (
  <>
    <ReactLenis root />
    <ReactLenisSnap rootContext duration={0.05} />
    <Reader />
    <div style={{ position: 'relative', height: 5000 }}>{children}</div>
  </>
)

beforeEach(() => {
  // @ts-expect-error - tells React that `act` is used on purpose
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  document.body.style.margin = '0'
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  window.scrollTo(0, 0)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

test('useSnapAdd registers its element while it is mounted', async () => {
  await render(
    page([<Slide key="a" top={1000} />, <Slide key="b" top={2000} />])
  )
  expect(snap!.elements.size).toBe(2)

  await render(page([<Slide key="b" top={2000} />]))
  expect(snap!.elements.size).toBe(1)

  snap!.goTo(0)
  await expect.poll(() => window.scrollY).toBe(2000)
})

test('useSnapAdd follows its options', async () => {
  await render(page(<Slide top={2000} options={{ align: 'start' }} />))
  await render(page(<Slide top={2000} options={{ align: 'end' }} />))

  expect(snap!.elements.size).toBe(1)
  snap!.goTo(0)
  await expect
    .poll(() => window.scrollY)
    .toBe(2100 - document.documentElement.clientHeight)
})

test('useSnap subscribes to the events, with the callback of the last render', async () => {
  const calls: string[] = []
  function Listener({ id }: { id: string }) {
    useSnap({
      onStart: ({ index }) => calls.push(`${id} start ${index}`),
      onComplete: ({ index }) => calls.push(`${id} complete ${index}`),
    })
    return null
  }

  await render(
    page([<Slide key="a" top={1000} />, <Listener key="b" id="old" />])
  )
  await render(
    page([<Slide key="a" top={1000} />, <Listener key="b" id="new" />])
  )
  snap!.goTo(0)

  await expect.poll(() => calls).toEqual(['new start 0', 'new complete 0'])
})

test('the Snap is destroyed when it unmounts', async () => {
  await render(page(null))
  const old = snap
  expect(old).toBeDefined()

  await render(<Reader />)

  expect(snap).toBeUndefined()
  expect(old!.isStopped).toBe(true)
})
