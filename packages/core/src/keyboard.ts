// What a key press scrolls in Chromium and WebKit: 40px per arrow, 87.5% of
// the viewport per page. No web API exposes the browser's own distances.
const LINE = 40
const PAGE = 0.875

// Inputs that only use Space: arrows and page keys scroll the page from them
const PRESSABLE_INPUTS = new Set([
  'button',
  'checkbox',
  'image',
  'reset',
  'submit',
])

/** Whether the focused element uses the key itself instead of scrolling. */
export function usesKey(element: EventTarget | undefined, key: string) {
  if (!(element instanceof HTMLElement)) return false

  const isPressable =
    element.matches('button, summary') ||
    (element instanceof HTMLInputElement && PRESSABLE_INPUTS.has(element.type))
  if (isPressable) return key === ' '

  return (
    element.isContentEditable ||
    element.matches('input, textarea, select, video, audio, embed, object') ||
    // A closed shadow root hides the element that has focus inside it, which
    // may be a text field: its host keeps every key
    (element.localName.includes('-') && !element.shadowRoot)
  )
}

/**
 * The deltas a key scrolls by, as a wheel would send them, or `undefined` for
 * a key that does not scroll.
 *
 * @param viewport Size of the viewport along the scroll axis
 * @param scroll Where the scroll is heading
 * @param limit The maximum scroll value
 */
export function getKeyDelta(
  { key, shiftKey }: KeyboardEvent,
  viewport: number,
  scroll: number,
  limit: number
) {
  // Shift + Space pages up, Shift + any other key selects text
  if (shiftKey && key !== ' ') return

  const page = viewport * PAGE

  if (key === 'ArrowUp') return { deltaX: 0, deltaY: -LINE }
  if (key === 'ArrowDown') return { deltaX: 0, deltaY: LINE }
  if (key === 'ArrowLeft') return { deltaX: -LINE, deltaY: 0 }
  if (key === 'ArrowRight') return { deltaX: LINE, deltaY: 0 }
  if (key === 'PageUp') return { deltaX: 0, deltaY: -page }
  if (key === 'PageDown') return { deltaX: 0, deltaY: page }
  if (key === ' ') return { deltaX: 0, deltaY: shiftKey ? -page : page }
  if (key === 'Home') return { deltaX: 0, deltaY: -scroll }
  if (key === 'End') return { deltaX: 0, deltaY: limit - scroll }
}
