import Lenis, { type LenisOptions, type ScrollCallback } from 'lenis'
import type {
  HTMLAttributes,
  InjectionKey,
  Plugin,
  PropType,
  ShallowRef,
  ToRefs,
} from 'vue'
import {
  defineComponent,
  h,
  onWatcherCleanup,
  provide,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue'

import { globalContext, type VueLenisContext } from './store'

export const LenisContextSymbol: InjectionKey<
  ShallowRef<VueLenisContext | null>
> = Symbol('LenisContext')

export type LenisExposed = {
  wrapper?: HTMLDivElement
  content?: HTMLDivElement
  lenis?: Lenis
}

const VueLenisImpl = defineComponent({
  name: 'VueLenis',
  props: {
    root: {
      type: Boolean as PropType<boolean>,
      default: false,
    },
    autoRaf: {
      type: Boolean as PropType<boolean>,
      default: true,
    },
    options: {
      type: Object as PropType<LenisOptions>,
      default: () => ({}),
    },
    props: {
      type: Object as PropType<HTMLAttributes>,
      default: () => ({}),
    },
  },
  setup(props, { slots, expose }) {
    const lenisRef = shallowRef<Lenis>()
    const wrapper = ref<HTMLDivElement>()
    const content = ref<HTMLDivElement>()
    expose<ToRefs<LenisExposed>>({
      lenis: lenisRef,
      wrapper,
      content,
    })

    watch(
      [() => props.options, wrapper, content],
      () => {
        if (typeof window === 'undefined') return
        if (!(props.root || (wrapper.value && content.value))) return

        const instance = new Lenis({
          ...props.options,
          ...(!props.root
            ? {
                wrapper: wrapper.value,
                content: content.value,
              }
            : {}),
          autoRaf: props.options?.autoRaf ?? props.autoRaf,
        })
        lenisRef.value = instance

        onWatcherCleanup(() => {
          instance.destroy()
          if (lenisRef.value === instance) {
            lenisRef.value = undefined
          }
        })
      },
      { deep: true, immediate: true }
    )

    const callbacks = reactive<
      { callback: ScrollCallback; priority: number }[]
    >([])

    function addCallback(callback: ScrollCallback, priority: number) {
      callbacks.push({ callback, priority })
      callbacks.sort((a, b) => a.priority - b.priority)
    }

    function removeCallback(callback: ScrollCallback) {
      const index = callbacks.findIndex((cb) => cb.callback === callback)
      if (index !== -1) {
        callbacks.splice(index, 1)
      }
    }

    const onScroll: ScrollCallback = (data) => {
      for (const { callback } of callbacks) {
        callback(data)
      }
    }

    const contextRef = shallowRef<VueLenisContext | null>({
      kind: 'pending',
      addCallback,
      removeCallback,
    })

    watch(
      [lenisRef, () => props.root],
      ([lenis, root]) => {
        lenis?.on('scroll', onScroll)
        const nextCtx: VueLenisContext = lenis
          ? { kind: 'ready', lenis, addCallback, removeCallback }
          : { kind: 'pending', addCallback, removeCallback }
        contextRef.value = nextCtx

        if (root && nextCtx.kind === 'ready') {
          globalContext.value = nextCtx
        }

        onWatcherCleanup(() => {
          lenis?.off('scroll', onScroll)
          if (
            root &&
            lenis &&
            globalContext.value?.kind === 'ready' &&
            globalContext.value.lenis === lenis
          ) {
            globalContext.value = null
          }
        })
      },
      { immediate: true }
    )

    if (!props.root) {
      provide(LenisContextSymbol, contextRef)
    }

    return () => {
      if (props.root) {
        return slots.default?.()
      }
      return h('div', { ref: wrapper, ...props?.props }, [
        h('div', { ref: content }, slots.default?.()),
      ])
    }
  },
})

export const VueLenis = VueLenisImpl as typeof VueLenisImpl & {
  new (): LenisExposed
}

export const vueLenisPlugin: Plugin = (app) => {
  app.component('vue-lenis', VueLenis)
  // Silence top-level useLenis injection warning while keeping fallback to globalContext
  app.provide(LenisContextSymbol, shallowRef<VueLenisContext | null>(null))
}

// @ts-expect-error
declare module '@vue/runtime-core' {
  export interface GlobalComponents {
    'vue-lenis': typeof VueLenis
  }
}
