import type Lenis from 'lenis'
import type { ScrollCallback } from 'lenis'
import { shallowRef } from 'vue'

export type AddLenisCallback = (
  callback: ScrollCallback,
  priority: number
) => void
export type RemoveLenisCallback = (callback: ScrollCallback) => void

export type VueLenisContext =
  | {
      kind: 'pending'
      addCallback: AddLenisCallback
      removeCallback: RemoveLenisCallback
    }
  | {
      kind: 'ready'
      lenis: Lenis
      addCallback: AddLenisCallback
      removeCallback: RemoveLenisCallback
    }

export const globalContext = shallowRef<VueLenisContext | null>(null)
