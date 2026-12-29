import { act, type ReactNode, useContext } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'

import Lenis from '../../core/index'
import LenisSync from '../../sync/index'
import {
  LenisContext,
  type LenisContextValue,
  type LenisInstance,
  ReactLenis,
  ReactLenisSync,
  useLenis,
} from '..'

let root: Root
let container: HTMLElement

const render = (node: ReactNode) => act(async () => root.render(node))

/** Report what `useLenis` returns here on every render */
function Reader({
  name,
  onRead,
}: {
  name?: string
  onRead: (lenis: LenisInstance | undefined) => void
}) {
  const nearest = useLenis()
  const named = useLenis(name ?? 'unused')
  onRead(name ? named : nearest)
  return null
}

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

test('root: Lenis runs on the page and useLenis reaches it from anywhere', async () => {
  let lenis: LenisInstance | undefined

  await render(
    <>
      <ReactLenis root />
      <Reader onRead={(value) => (lenis = value)} />
    </>
  )

  expect(lenis).toBeInstanceOf(Lenis)
  expect(lenis!.rootElement).toBe(document.documentElement)
  // no wrapper around the page
  expect(container.childElementCount).toBe(0)

  await render(<Reader onRead={(value) => (lenis = value)} />)
  expect(lenis).toBeUndefined()
  expect(document.documentElement.classList.contains('lenis')).toBe(false)
})

test('useLenis takes the nearest instance, or the one it names', async () => {
  let nearest: LenisInstance | undefined
  let named: LenisInstance | undefined
  let page: LenisInstance | undefined

  await render(
    <>
      <ReactLenis root />
      <ReactLenis name="sidebar" className="sidebar">
        <Reader onRead={(value) => (nearest = value)} />
      </ReactLenis>
      <Reader onRead={(value) => (page = value)} />
      <Reader name="sidebar" onRead={(value) => (named = value)} />
    </>
  )

  const sidebar = container.querySelector('.sidebar')
  expect(nearest!.rootElement).toBe(sidebar)
  expect(named).toBe(nearest)
  expect(page!.rootElement).toBe(document.documentElement)
})

test('useLenis runs its callback on scroll, by priority, until it unmounts', async () => {
  const calls: string[] = []
  function Callback({ id, priority }: { id: string; priority: number }) {
    useLenis(() => calls.push(id), priority, [])
    return null
  }
  let lenis: LenisInstance | undefined
  const page = (children: ReactNode) => (
    <ReactLenis root>
      <Reader onRead={(value) => (lenis = value)} />
      {children}
      <div style={{ height: 5000 }} />
    </ReactLenis>
  )

  await render(
    page([
      <Callback key="late" id="late" priority={1} />,
      <Callback key="early" id="early" priority={0} />,
    ])
  )
  calls.length = 0
  ;(lenis as Lenis).reset()
  expect(calls).toEqual(['early', 'late'])

  await render(page([<Callback key="late" id="late" priority={1} />]))
  calls.length = 0
  ;(lenis as Lenis).reset()
  expect(calls).toEqual(['late'])
})

test('new options make a new instance, the same options do not', async () => {
  const seen = new Set<LenisInstance>()
  const page = (lerp: number) => (
    <ReactLenis root options={{ wheel: { lerp } }}>
      <Reader onRead={(value) => value && seen.add(value)} />
    </ReactLenis>
  )

  await render(page(0.1))
  await render(page(0.1))
  expect(seen.size).toBe(1)

  await render(page(0.2))
  expect(seen.size).toBe(2)
  expect(([...seen][1] as Lenis).options.wheel.lerp).toBe(0.2)
})

test('eventsTarget can be an element rendered by React', async () => {
  let lenis: LenisInstance | undefined
  const page = (eventsTarget?: HTMLElement) => (
    <>
      <div id="a" />
      <div id="b" />
      <ReactLenis options={{ eventsTarget }}>
        <Reader onRead={(value) => (lenis = value)} />
      </ReactLenis>
    </>
  )

  await render(page())
  const a = container.querySelector<HTMLElement>('#a')!
  const b = container.querySelector<HTMLElement>('#b')!

  await render(page(a))
  const first = lenis as Lenis
  expect(first.options.eventsTarget).toBe(a)

  // a rerender keeps the instance, a new target replaces it
  await render(page(a))
  expect(lenis).toBe(first)
  await render(page(b))
  expect((lenis as Lenis).options.eventsTarget).toBe(b)
})

test('ReactLenisSync gives its instance to useLenis', async () => {
  let lenis: LenisInstance | undefined

  await render(
    <>
      <ReactLenisSync />
      <Reader onRead={(value) => (lenis = value)} />
    </>
  )

  expect(lenis).toBeInstanceOf(LenisSync)
})

test.each([
  ['ReactLenis', ReactLenis, Lenis],
  ['ReactLenisSync', ReactLenisSync, LenisSync],
])('%s hides the outer instance before its own is ready', async (_, Provider, Instance) => {
  const seen: (LenisContextValue | null)[] = []
  let nearest: LenisInstance | undefined
  function Context() {
    seen.push(useContext(LenisContext))
    return null
  }

  await render(
    <ReactLenis root>
      <Reader onRead={(value) => (nearest = value)} />
    </ReactLenis>
  )
  const outer = nearest
  expect(outer).toBeInstanceOf(Lenis)

  await render(
    <ReactLenis root>
      <Provider rootContext={false}>
        <Context />
        <Reader onRead={(value) => (nearest = value)} />
      </Provider>
    </ReactLenis>
  )

  expect(seen[0]).toMatchObject({ lenis: undefined })
  expect(seen.at(-1)?.lenis).toBeInstanceOf(Instance)
  expect(seen.at(-1)?.lenis).toBe(nearest)
  expect(nearest).not.toBe(outer)
})

test('callbacks can be added and removed while scrolling', async () => {
  const calls: string[] = []
  let context: LenisContextValue | null = null
  function Context() {
    context = useContext(LenisContext)
    return null
  }

  await render(
    <ReactLenis options={{ autoRaf: false }}>
      <Context />
    </ReactLenis>
  )
  const { lenis, addCallback, removeCallback } = context!

  const removed = () => calls.push('removed')
  addCallback(() => {
    calls.push('first')
    if (calls.length > 1) return
    removeCallback(removed)
    addCallback(() => calls.push('added'), -1)
  }, 0)
  addCallback(removed, 1)
  addCallback(() => calls.push('last'), 2)

  lenis!.resize()
  expect(calls).toEqual(['first', 'last'])

  calls.length = 0
  lenis!.resize()
  expect(calls).toEqual(['added', 'first', 'last'])
})
