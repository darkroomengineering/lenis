/**
 * Emitter class to handle events
 * @example
 * const emitter = new Emitter()
 * emitter.on('event', (data) => {
 *   console.log(data)
 * })
 * emitter.emit('event', 'data')
 */
export class Emitter {
  private events: Record<
    string,
    Array<(...args: unknown[]) => void> | undefined
  > = {}

  /**
   * Emit an event with the given data
   * @param event Event name
   * @param args Data to pass to the event handlers
   */
  emit(event: string, ...args: unknown[]) {
    const callbacks = this.events[event]
    if (!callbacks || callbacks.length === 0) return

    for (let i = 0, length = callbacks.length; i < length; i++) {
      callbacks[i]?.(...args)
    }
  }

  /**
   * Add a callback to the event
   * @param event Event name
   * @param cb Callback function
   * @returns Unsubscribe function
   */
  on<CB extends (...args: unknown[]) => void>(event: string, cb: CB) {
    const callbacks = this.events[event]
    if (callbacks) {
      callbacks.push(cb)
    } else {
      this.events[event] = [cb]
    }

    return () => {
      this.off(event, cb)
    }
  }

  /**
   * Remove a callback from the event
   * @param event Event name
   * @param callback Callback function
   */
  off<CB extends (...args: unknown[]) => void>(event: string, callback: CB) {
    const callbacks = this.events[event]
    if (!callbacks) return

    const next = callbacks.filter((i) => callback !== i)
    if (next.length === 0) {
      delete this.events[event]
    } else {
      this.events[event] = next
    }
  }

  /**
   * Remove all event listeners and clean up
   */
  destroy() {
    this.events = {}
  }
}
