import Lenis from '../../../packages/core/index'
import LenisSync from '../../../packages/core/sync'
import Snap from '../../../packages/snap/index'

function bootExample(mode: string): void {
  if (mode === 'snap') {
    const lenis = new Lenis({ autoRaf: true })
    const snap = new Snap(lenis, {
      mode: 'closest',
      distanceThreshold: Number.POSITIVE_INFINITY,
    })
    const sections = document.querySelectorAll<HTMLElement>(
      '[data-snap-section]'
    )
    if (sections[0]) {
      snap.addElement(sections[0], { align: 'start', direction: 1 })
      snap.addElement(sections[0], { align: 'end', direction: -1 })
    }
    if (sections[1]) snap.addElement(sections[1], { align: 'center' })
    if (sections[2]) snap.addElement(sections[2], { align: 'center' })
    if (sections[3]) {
      snap.addElement(sections[3], { align: 'start', direction: 1 })
      snap.addElement(sections[3], { align: 'end', direction: -1 })
    }
    return
  }

  if (mode === 'slideshow') {
    const lenis = new Lenis({ autoRaf: true })
    const snap = new Snap(lenis, {
      mode: 'directional',
      lock: true,
      distanceThreshold: '100%',
      duration: 1,
    })
    const slides = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slide]')
    )
    const dots = Array.from(
      document.querySelectorAll<HTMLElement>('[data-dot]')
    )
    for (const slide of slides) {
      const screens = Number(slide.dataset.screens) || 1
      if (screens > 1) {
        snap.addElement(slide, { align: 'start', direction: 1 })
        snap.addElement(slide, { align: 'end', direction: -1 })
      } else {
        snap.addElement(slide, { align: 'start' })
      }
    }
    lenis.on('scroll', ({ scroll }) => {
      const vh = window.innerHeight || 1
      const pos = (scroll + vh / 2) / vh
      let edge = 0
      let active = slides.length - 1
      for (let i = 0; i < slides.length; i++) {
        edge += Number(slides[i]?.dataset.screens) || 1
        if (pos < edge) {
          active = i
          break
        }
      }
      for (let i = 0; i < dots.length; i++) {
        const dot = dots[i]
        if (dot) dot.style.opacity = i === active ? '1' : '0.3'
      }
    })
    return
  }

  if (mode === 'sync') {
    const syncCol = document.getElementById('sync-column')
    const nativeGhost = document.getElementById('native-ghost')
    const syncGhost = document.getElementById('sync-ghost')
    if (!syncCol || !nativeGhost || !syncGhost) return

    const nativeCol = syncCol.cloneNode(true) as HTMLElement
    nativeCol.style.cssText = 'position:absolute;top:0;left:0;width:50%'
    document.body.before(nativeCol)

    const draw = (el: HTMLElement, y: number) => {
      el.style.transform = `translate3d(0, ${-y}px, 0)`
    }
    window.addEventListener('scroll', () => draw(nativeGhost, window.scrollY), {
      passive: true,
    })
    const sync = new LenisSync()
    sync.on('scroll', ({ scroll }) => draw(syncGhost, scroll))
  }
}

function bootPlayground(mode: string): void {
  if (mode === 'index') return
  if (mode === 'touch-debug') {
    const log = document.getElementById('touch-log')
    const write = (e: TouchEvent) => {
      if (!log) return
      const t = e.touches[0] ?? e.changedTouches[0]
      log.textContent = `${e.type} | touches=${e.touches.length} | x=${Math.round(t?.clientX ?? 0)} y=${Math.round(t?.clientY ?? 0)} | cancelable=${e.cancelable}`
    }
    window.addEventListener('touchstart', write, { passive: true })
    window.addEventListener('touchmove', write, { passive: true })
    window.addEventListener('touchend', write, { passive: true })
    return
  }

  if (mode === 'core') {
    const lenis = new Lenis({
      autoRaf: true,
      anchors: true,
      autoToggle: true,
      allowNestedScroll: true,
      stopInertiaOnNavigate: true,
    })
    const hud = document.getElementById('pg-hud')
    lenis.on('scroll', (l) => {
      if (hud) {
        hud.textContent = `scroll: ${Math.round(l.scroll)} | vel: ${l.velocity.toFixed(1)} | isScrolling: ${String(l.isScrolling)}`
      }
    })
    document.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('[data-action]')
      const act = btn?.dataset.action
      if (!act) return
      if (act === 'top') lenis.scrollTo(0)
      else if (act === 'center') lenis.scrollTo(lenis.limit / 2)
      else if (act === 'bottom') lenis.scrollTo('bottom')
      else if (act === 'stop') lenis.stop()
      else if (act === 'start') lenis.start()
      else if (act === 'lock') lenis.lock()
      else if (act === 'unlock') lenis.unlock()
    })
    return
  }

  if (mode === 'snap') {
    const lenis = new Lenis({ autoRaf: true, lerp: 0.1 })
    const snap = new Snap(lenis, {
      type: 'lock',
      duration: 1,
      distanceThreshold: '50%',
      debounce: 500,
    })
    snap.addElements(
      Array.from(document.querySelectorAll<HTMLElement>('[data-pg-snap]'))
    )
    return
  }

  if (mode === 'horizontal') {
    new Lenis({
      autoRaf: true,
      orientation: 'horizontal',
      gestureOrientation: 'both',
    })
    return
  }

  if (mode === 'infinite') {
    new Lenis({ autoRaf: true, infinite: true })
    return
  }

  if (mode === 'nested-smooth') {
    new Lenis({ autoRaf: true, allowNestedScroll: 'smooth' })
    return
  }

  if (mode === 'anchors') {
    new Lenis({ autoRaf: true, anchors: true })
    return
  }

  if (mode === 'scroll-margin') {
    new Lenis({ autoRaf: true, anchors: { offset: -20 } })
  }
}

const exampleMain = document.querySelector<HTMLElement>('[data-example]')
if (exampleMain?.dataset.example) bootExample(exampleMain.dataset.example)

const pgMain = document.querySelector<HTMLElement>('[data-playground]')
if (pgMain?.dataset.playground) bootPlayground(pgMain.dataset.playground)
