import type Lenis from 'lenis'
import type { ScrollCallback } from 'lenis'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import {
  type App,
  createApp,
  defineComponent,
  h,
  inject,
  nextTick,
  type ShallowRef,
} from 'vue'

import {
  AddCallbackSymbol,
  LenisSymbol,
  RemoveCallbackSymbol,
  VueLenis,
} from '../src/provider'

let app: App
let container: HTMLElement
let lenisRef: ShallowRef<Lenis | undefined>
let addCallback: (callback: ScrollCallback, priority: number) => void
let removeCallback: (callback: ScrollCallback) => void

beforeEach(async () => {
  container = document.createElement('div')
  document.body.append(container)

  const Child = defineComponent({
    setup() {
      lenisRef = inject(LenisSymbol)!
      addCallback = inject(AddCallbackSymbol)!
      removeCallback = inject(RemoveCallbackSymbol)!

      return () => h('div', { style: 'height: 2000px' })
    },
  })

  app = createApp({
    render() {
      return h(
        VueLenis,
        {
          autoRaf: false,
          props: { style: 'height: 400px; overflow: auto' },
        },
        { default: () => h(Child) }
      )
    },
  })

  app.mount(container)
  await nextTick()
  await nextTick()
  expect(lenisRef.value).toBeDefined()
})

afterEach(() => {
  app.unmount()
  container.remove()
})

test('removing an unregistered callback leaves registered callbacks intact', () => {
  const first = vi.fn<ScrollCallback>()
  const last = vi.fn<ScrollCallback>()
  const unregistered = vi.fn<ScrollCallback>()

  addCallback(first, 0)
  addCallback(last, 1)

  removeCallback(unregistered)
  lenisRef.value!.reset()

  expect(first).toHaveBeenCalledTimes(1)
  expect(last).toHaveBeenCalledTimes(1)
})

test('removing the same callback twice does not remove another callback', () => {
  const first = vi.fn<ScrollCallback>()
  const last = vi.fn<ScrollCallback>()

  addCallback(first, 0)
  addCallback(last, 1)

  removeCallback(first)
  removeCallback(first)
  lenisRef.value!.reset()

  expect(first).not.toHaveBeenCalled()
  expect(last).toHaveBeenCalledTimes(1)
})

test('a callback that removes itself while scrolling does not skip the next one', () => {
  const calls: string[] = []
  const once = () => {
    calls.push('once')
    removeCallback(once)
  }

  addCallback(once, 0)
  addCallback(() => calls.push('next'), 1)

  lenisRef.value!.reset()
  lenisRef.value!.reset()

  expect(calls).toEqual(['once', 'next', 'next'])
})

test('a callback removed while scrolling is not called', () => {
  const removed = vi.fn<ScrollCallback>()
  const last = vi.fn<ScrollCallback>()

  addCallback(() => removeCallback(removed), 0)
  addCallback(removed, 1)
  addCallback(last, 2)

  lenisRef.value!.reset()

  expect(removed).not.toHaveBeenCalled()
  expect(last).toHaveBeenCalledTimes(1)
})

test('a callback added while scrolling waits for the next scroll', () => {
  const calls: string[] = []
  const added = () => calls.push('added')

  addCallback(() => {
    calls.push('first')
    if (calls.length === 1) addCallback(added, -1)
  }, 0)

  lenisRef.value!.reset()
  expect(calls).toEqual(['first'])

  lenisRef.value!.reset()
  expect(calls).toEqual(['first', 'added', 'first'])
})
