export type RafCallback = (time: number, delta: number) => void

interface RafEntry {
  cb: RafCallback
  priority: number
  active: boolean
}

const entries: RafEntry[] = []
let snapshot: readonly RafEntry[] = []
let snapshotDirty = false
let rafId: number | null = null
let lastTime: number | null = null
let visibilityBound = false

function isHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden
}

function stop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  lastTime = null
}

function onVisibilityChange(): void {
  if (isHidden()) {
    stop()
  } else {
    wakeRaf()
  }
}

function bindVisibility(): void {
  if (visibilityBound || typeof document === 'undefined') return
  visibilityBound = true
  document.addEventListener('visibilitychange', onVisibilityChange)
}

function tick(time: number): void {
  rafId = null
  if (entries.length === 0 || isHidden()) {
    lastTime = null
    return
  }

  const delta = lastTime === null ? 0 : Math.max(0, time - lastTime)
  lastTime = time

  if (snapshotDirty) {
    snapshot = entries.slice()
    snapshotDirty = false
  }

  for (let i = 0; i < snapshot.length; i++) {
    const entry = snapshot[i]
    if (entry?.active) {
      entry.cb(time, delta)
    }
  }

  if (entries.length > 0 && !isHidden() && rafId === null) {
    rafId = requestAnimationFrame(tick)
  } else if (entries.length === 0) {
    lastTime = null
  }
}

export function wakeRaf(): void {
  if (typeof requestAnimationFrame === 'undefined') return
  if (entries.length === 0 || isHidden() || rafId !== null) return
  lastTime = null
  rafId = requestAnimationFrame(tick)
}

export function addRaf(cb: RafCallback, priority = 0): () => void {
  bindVisibility()

  const entry: RafEntry = { cb, priority, active: true }

  let insertAt = entries.length
  for (let i = 0; i < entries.length; i++) {
    const current = entries[i]
    if (current && priority < current.priority) {
      insertAt = i
      break
    }
  }
  entries.splice(insertAt, 0, entry)
  snapshotDirty = true

  wakeRaf()

  return () => {
    if (!entry.active) return
    entry.active = false
    const idx = entries.indexOf(entry)
    if (idx !== -1) {
      entries.splice(idx, 1)
      snapshotDirty = true
    }
    if (entries.length === 0) {
      stop()
    }
  }
}
