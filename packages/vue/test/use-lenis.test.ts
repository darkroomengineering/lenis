import type Lenis from 'lenis'
import { afterEach, beforeEach, expect, test } from 'vitest'
import {
  type App,
  type ComputedRef,
  createApp,
  defineComponent,
  h,
  nextTick,
  ref,
  type VNodeChild,
} from 'vue'

import { useLenis, VueLenis } from '../index'

let app: App | undefined
let container: HTMLElement

async function mount(render: () => VNodeChild) {
  app = createApp({ render })
  app.mount(container)
  // the instance is created once its elements are in the page
  await nextTick()
  await nextTick()
}

/** A component that runs `setup` and renders nothing */
const run = (setup: () => void) =>
  h(
    defineComponent({
      setup() {
        setup()
        return () => null
      },
    })
  )

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
})

afterEach(() => {
  app?.unmount()
  app = undefined
  container.remove()
})

test('root: Lenis runs on the page and useLenis reaches it from anywhere', async () => {
  let lenis: ComputedRef<Lenis | undefined>

  await mount(() => [
    h(VueLenis, { root: true }),
    run(() => {
      lenis = useLenis()
    }),
  ])

  expect(lenis!.value?.rootElement).toBe(document.documentElement)

  app!.unmount()
  app = undefined
  expect(document.documentElement.classList.contains('lenis')).toBe(false)
})

test('useLenis takes the nearest instance, or the one it names', async () => {
  const found: Record<string, ComputedRef<Lenis | undefined>> = {}

  await mount(() => [
    h(VueLenis, { root: true }),
    h(
      VueLenis,
      { name: 'sidebar', props: { class: 'sidebar' } },
      {
        default: () =>
          run(() => {
            found.nearest = useLenis()
          }),
      }
    ),
    run(() => {
      found.page = useLenis()
      found.named = useLenis('sidebar')
    }),
  ])

  const sidebar = container.querySelector('.sidebar')
  expect(found.nearest!.value?.rootElement).toBe(sidebar)
  expect(found.named!.value).toBe(found.nearest!.value)
  expect(found.page!.value?.rootElement).toBe(document.documentElement)
})

test('useLenis runs its callback on scroll, by priority, until it unmounts', async () => {
  const calls: string[] = []
  const showEarly = ref(true)
  let lenis: ComputedRef<Lenis | undefined>
  const Callback = defineComponent({
    props: { id: { type: String, required: true }, priority: Number },
    setup(props) {
      useLenis(() => calls.push(props.id), props.priority)
      return () => null
    },
  })

  await mount(() =>
    h(
      VueLenis,
      { root: true },
      {
        default: () => [
          h(
            defineComponent({
              setup() {
                lenis = useLenis()
                return () => null
              },
            })
          ),
          h(Callback, { key: 'late', id: 'late', priority: 1 }),
          showEarly.value &&
            h(Callback, { key: 'early', id: 'early', priority: 0 }),
        ],
      }
    )
  )

  calls.length = 0
  lenis!.value!.reset()
  expect(calls).toEqual(['early', 'late'])

  showEarly.value = false
  await nextTick()
  calls.length = 0
  lenis!.value!.reset()
  expect(calls).toEqual(['late'])
})
