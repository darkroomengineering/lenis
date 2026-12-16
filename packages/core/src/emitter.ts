// Minimal zero-allocation event emitter
export class Emitter {
  private events: Record<
    string,
    Array<(...args: unknown[]) => void> | undefined
  > = {}

  emit(event: string, ...args: unknown[]) {
    const callbacks = this.events[event]
    if (!callbacks) return

    for (let i = 0, len = callbacks.length; i < len; i++) {
      callbacks[i]?.(...args)
    }
  }

  on<CB extends (...args: unknown[]) => void>(event: string, cb: CB) {
    ;(this.events[event] ??= []).push(cb)
    return () => this.off(event, cb)
  }

  off<CB extends (...args: unknown[]) => void>(event: string, callback: CB) {
    const next = this.events[event]?.filter((i) => callback !== i)
    if (next?.length) {
      this.events[event] = next
    } else {
      delete this.events[event]
    }
  }

  destroy() {
    this.events = {}
  }
}
