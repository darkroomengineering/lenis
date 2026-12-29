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
  // no prototype, so event names like `toString` are not inherited members
  private events: Record<
    string,
    Array<(...args: unknown[]) => void> | undefined
  > = Object.create(null)

  /**
   * Emit an event with the given data
   * @param event Event name
   * @param args Data to pass to the event handlers
   */
  emit(event: string, ...args: unknown[]) {
    // a snapshot: callbacks added while emitting wait for the next emit,
    // and one removed while emitting is not called for this one
    const callbacks = [...(this.events[event] || [])]
    for (const callback of callbacks) {
      if (this.events[event]?.includes(callback)) {
        callback(...args)
      }
    }
  }

  /**
   * Add a callback to the event
   * @param event Event name
   * @param cb Callback function
   * @returns Unsubscribe function
   */
  on<CB extends (...args: unknown[]) => void>(event: string, cb: CB) {
    // Add the callback to the event's callback list, or create a new list with the callback
    if (this.events[event]) {
      this.events[event].push(cb)
    } else {
      this.events[event] = [cb]
    }

    // Return an unsubscribe function
    return () => {
      this.events[event] = this.events[event]?.filter((i) => cb !== i)
    }
  }

  /**
   * Remove a callback from the event
   * @param event Event name
   * @param callback Callback function
   */
  off<CB extends (...args: unknown[]) => void>(event: string, callback: CB) {
    this.events[event] = this.events[event]?.filter((i) => callback !== i)
  }

  /**
   * Remove all event listeners and clean up
   */
  destroy() {
    this.events = Object.create(null)
  }
}
