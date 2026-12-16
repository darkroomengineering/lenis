import Snap from '../../../packages/snap/index'
import { initShell } from './shell'
import { mountHomeGPU } from './webgpu'

const clamp = (min: number, val: number, max: number) =>
  Math.max(min, Math.min(val, max))

const mapRange = (
  inMin: number,
  inMax: number,
  val: number,
  outMin: number,
  outMax: number
) => ((val - inMin) * (outMax - outMin)) / (inMax - inMin || 1) + outMin

function bootHome(): void {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
  window.scrollTo(0, 0)

  const shell = initShell({ mountWebGL: mountHomeGPU })
  const { lenis, webgl, setTheme } = shell
  const ac = new AbortController()
  const { signal } = ac

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
  const isDesktop = () => window.innerWidth >= 800

  // 1. Intro Preloader (desktop only, skipped under reduced-motion)
  const introEl = document.getElementById('home-intro')
  const heroEl = document.getElementById('home-hero')
  const introEiEl = introEl?.querySelector('.home-intro__ei')

  const revealHero = () => {
    heroEl?.classList.add('is-ready')
    document.documentElement.classList.remove('no-scroll')
    lenis.start()
  }

  if (introEl && isDesktop() && !reducedMotion) {
    document.documentElement.classList.add('no-scroll')
    lenis.stop()
    let glyphDone = false

    introEl.addEventListener(
      'transitionend',
      (e) => {
        if ((e.target as Element).tagName === 'path' && !glyphDone) {
          glyphDone = true
          introEiEl?.classList.add('is-out')
          heroEl?.classList.add('is-ready')
        }
        if (e.target === introEl) {
          document.documentElement.classList.remove('no-scroll')
          lenis.start()
          introEl.remove()
        }
      },
      { signal }
    )

    window.setTimeout(() => {
      introEl.classList.add('is-loaded')
    }, 150)

    // Safety fallback in case transitions are interrupted
    window.setTimeout(() => {
      if (document.documentElement.classList.contains('no-scroll')) {
        revealHero()
        introEl.remove()
      }
    }, 2800)
  } else {
    introEl?.remove()
    revealHero()
  }

  // 2. AppearTitle intersection observer
  const titles = document.querySelectorAll<HTMLElement>('[data-appear-title]')
  if (reducedMotion || !isDesktop()) {
    for (const el of titles) el.classList.add('is-visible')
  } else {
    const titleIo = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
          }
        }
      },
      { threshold: 0.5 }
    )
    for (const el of titles) titleIo.observe(el)
  }

  // 3. Cached layout geometry (measured outside rAF loop)
  const whyEl = document.querySelector<HTMLElement>('[data-threshold-why]')
  const cardsEl = document.querySelector<HTMLElement>('[data-threshold-cards]')
  const hslidesTrack = document.querySelector<HTMLElement>(
    '[data-hslides-track]'
  )
  const zoomEl = document.querySelector<HTMLElement>('[data-home-zoom]')
  const lightEl = document.querySelector<HTMLElement>('[data-threshold-light]')
  const featuresEl = document.querySelector<HTMLElement>(
    '[data-threshold-features]'
  )
  const featureWraps = Array.from(
    document.querySelectorAll<HTMLElement>('[data-feature-card]')
  )
  const parallaxEls = Array.from(
    document.querySelectorAll<HTMLElement>('[data-parallax]')
  ).map((el) => ({
    el,
    speed: Number(el.dataset.parallax) || 0,
    top: 0,
    height: 0,
  }))

  let vh = window.innerHeight
  let vw = window.innerWidth
  let cardsTop = 0
  let cardsHeight = 0
  let trackWidth = 0
  let zoomTop = 0
  let zoomHeight = 0
  let featuresTop = 0
  let featuresHeight = 0

  const docTop = (el: HTMLElement | null) =>
    el ? el.getBoundingClientRect().top + window.scrollY : 0

  let snap: Snap | null = null

  const measure = () => {
    vh = window.innerHeight
    vw = Math.min(window.innerWidth, document.documentElement.offsetWidth)

    if (cardsEl && hslidesTrack) {
      if (isDesktop()) {
        trackWidth = hslidesTrack.scrollWidth
        cardsEl.style.height = `${trackWidth}px`
      } else {
        cardsEl.style.height = ''
        hslidesTrack.style.transform = ''
        trackWidth = 0
      }
      cardsTop = docTop(cardsEl)
      cardsHeight = cardsEl.offsetHeight
    }

    zoomTop = docTop(zoomEl)
    zoomHeight = zoomEl?.offsetHeight ?? 0

    featuresTop = docTop(featuresEl)
    featuresHeight = featuresEl?.offsetHeight ?? 0

    for (const item of parallaxEls) {
      item.top = docTop(item.el)
      item.height = item.el.offsetHeight
    }

    const whyTop = docTop(whyEl) - vh / 2
    const whyHeight = whyEl?.offsetHeight ?? 0
    const lightTop = docTop(lightEl) - vh

    lenis.resize()
    snap?.resize()

    webgl?.setThresholds({
      top: 0,
      'why-start': whyTop,
      'why-end': whyTop + whyHeight,
      'cards-start': cardsTop - vh / 2,
      'cards-end': cardsTop - vh / 2 + cardsHeight,
      'red-end': cardsTop - vh / 2 + cardsHeight + vh,
      'light-start': lightTop,
      features: featuresTop,
      end: Math.max(lenis.limit, featuresTop + featuresHeight),
    })
  }

  measure()
  window.addEventListener('resize', measure, { passive: true, signal })
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(measure)
    ro.observe(document.body)
  }

  // 4. Directional Snap matching lenis.dev
  snap = new Snap(lenis, {
    mode: 'directional',
    distanceThreshold: '50%',
  })
  if (heroEl) snap.addElement(heroEl, { align: 'start' })
  if (cardsEl) {
    snap.addElement(cardsEl, { align: 'start', direction: 1 })
    snap.addElement(cardsEl, { align: 'end', direction: -1 })
  }
  if (zoomEl) snap.addElement(zoomEl, { align: 'start' })
  const introSnapEl = document.querySelector<HTMLElement>('[data-snap-intro]')
  if (introSnapEl) snap.addElement(introSnapEl, { align: 'center' })
  const footerSnapEl = document.querySelector<HTMLElement>('[data-snap-footer]')
  if (footerSnapEl) snap.addElement(footerSnapEl, { align: 'end' })

  // 5. Single scroll handler (quantized writes, zero layout reads!)
  let lastHSlideX = -1
  let lastP1 = -1
  let lastP2 = -1
  let lastFeatureStep = -1

  const onScroll = (scroll: number) => {
    heroEl?.classList.toggle('has-scrolled', scroll > 10)

    // Parallax
    if (!reducedMotion && isDesktop()) {
      for (const item of parallaxEls) {
        const start = item.top - vh
        const end = item.top + item.height
        if (scroll >= start - vh && scroll <= end + vh) {
          const p = clamp(0, mapRange(start, end, scroll, -1, 1), 1)
          const y = Math.round(p * vw * item.speed * 0.1 * 10) / 10
          item.el.style.transform = `translate3d(0, ${y}px, 0)`
        }
      }
    }

    // Horizontal slides (single track transform!)
    if (hslidesTrack && isDesktop() && trackWidth > vw) {
      const start = cardsTop - vh
      const end = cardsTop + cardsHeight
      const p = clamp(0, mapRange(start, end, scroll, 0, 1), 1)
      const x = Math.round(p * (trackWidth - vw) * 10) / 10
      if (x !== lastHSlideX) {
        lastHSlideX = x
        hslidesTrack.style.transform = `translate3d(${-x}px, 0, 0)`
      }
    }

    // Zoom transition + theme flip
    if (zoomEl && zoomHeight > 0) {
      const start = zoomTop + vh * 0.5
      const end = zoomTop + zoomHeight - vh
      const progress = clamp(0, mapRange(start, end, scroll, 0, 1), 1)
      const center = 0.6
      const p1 = clamp(0, mapRange(0, center, progress, 0, 1), 1)
      const p2 = clamp(0, mapRange(center - 0.055, 1, progress, 0, 1), 1)

      if (p1 !== lastP1) {
        lastP1 = p1
        zoomEl.style.setProperty('--progress1', String(p1))
      }
      if (p2 !== lastP2) {
        lastP2 = p2
        zoomEl.style.setProperty('--progress2', String(p2))
        setTheme(p2 === 1 ? 'light' : 'dark')
      }
      if (progress === 1) {
        zoomEl.style.backgroundColor = 'currentColor'
      } else if (zoomEl.style.backgroundColor) {
        zoomEl.style.removeProperty('background-color')
      }
    }

    // Feature cards fan
    if (featuresEl && featuresHeight > 0) {
      const start = featuresTop - vh * 2
      const end = featuresTop + featuresHeight - vh
      const progress = clamp(0, mapRange(start, end, scroll, 0, 1), 1)
      const step = Math.floor(progress * (featureWraps.length + 1))
      if (step !== lastFeatureStep) {
        lastFeatureStep = step
        for (let i = 0; i < featureWraps.length; i++) {
          featureWraps[i]?.classList.toggle('is-current', i <= step - 1)
        }
      }
    }
  }

  shell.onScroll((instance) => onScroll(instance.scroll))
  onScroll(0)
}

bootHome()
