import type Lenis from 'lenis'
import type { ScrollCallback } from 'lenis'
import {
  type ComputedRef,
  computed,
  inject,
  nextTick,
  onWatcherCleanup,
  watch,
} from 'vue'

import { LenisContextSymbol } from './provider'
import { globalContext, type VueLenisContext } from './store'

export function useLenis(
  callback?: ScrollCallback,
  priority = 0
): ComputedRef<Lenis | undefined> {
  const localContext = inject(LenisContextSymbol, null)

  // Local non-root provider takes precedence even while pending so callbacks
  // never bind to the nested provider while reading the global root instance.
  const activeContext = computed<VueLenisContext | null>(
    () => localContext?.value ?? globalContext.value
  )

  const lenis = computed(() =>
    activeContext.value?.kind === 'ready'
      ? activeContext.value.lenis
      : undefined
  )

  if (typeof window !== 'undefined') {
    // Wait two ticks to make sure the lenis instance is mounted
    void nextTick()
      .then(() => nextTick())
      .then(() => {
        // @ts-expect-error - import.meta.env is available in vite and nuxt
        if (!lenis.value && import.meta.env.DEV) {
          console.warn(
            'No lenis instance found, either mount a root lenis instance or wrap your component in a lenis provider'
          )
        }
      })
  }

  watch(
    activeContext,
    (ctx) => {
      if (ctx?.kind !== 'ready' || !callback) return

      ctx.addCallback(callback, priority)
      callback(ctx.lenis)

      onWatcherCleanup(() => {
        ctx.removeCallback(callback)
      })
    },
    {
      immediate: true,
    }
  )

  return lenis
}
