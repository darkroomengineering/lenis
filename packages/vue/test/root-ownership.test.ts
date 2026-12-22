import type Lenis from 'lenis'
import { expect, test } from 'vite-plus/test'
import {
  type ComputedRef,
  createApp,
  defineComponent,
  h,
  nextTick,
  shallowRef,
} from 'vue'

import { useLenis, VueLenis } from '../index'

test('unmounting an older root preserves the newer root for external consumers', async () => {
  const container = document.createElement('div')
  document.body.append(container)

  const roots = shallowRef<string[]>([])
  const calls: (Lenis | undefined)[] = []
  let current!: ComputedRef<Lenis | undefined>

  const Observer = defineComponent(function Observer() {
    current = useLenis((lenis) => calls.push(lenis))
    return () => null
  })

  const app = createApp({
    render: () => [
      h(Observer),
      ...roots.value.map((key) =>
        h(VueLenis, { key, root: true, autoRaf: false })
      ),
    ],
  })

  async function show(...keys: string[]) {
    roots.value = keys
    await nextTick()
    return current.value
  }

  try {
    app.mount(container)

    const outgoing = await show('outgoing')
    expect(outgoing).toBeDefined()

    const incoming = await show('outgoing', 'incoming')
    expect(incoming).toBeDefined()
    expect(incoming === outgoing).toBe(false)

    expect((await show('incoming')) === incoming).toBe(true)

    // the callback still runs on the newer root
    calls.length = 0
    incoming!.reset()
    expect(calls.length).toBe(1)
    expect(calls[0] === incoming).toBe(true)

    expect(await show()).toBeUndefined()
  } finally {
    app.unmount()
    container.remove()
  }
})
