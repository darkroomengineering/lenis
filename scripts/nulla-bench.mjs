import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { arch, cpus, platform } from 'node:os'
import { resolve } from 'node:path'
import {
  brotliCompressSync,
  constants as zlibConstants,
  gzipSync,
} from 'node:zlib'

import { chromium } from 'playwright'

const NULLA_REVISION = '4aaddf281ce69895c4346bc172dffc0f61fe77b7'
const ORIGINAL_BASE = (process.env.ORIGINAL_URL || 'https://lenis.dev').replace(
  /\/+$/,
  ''
)
const CANDIDATE_BASE = (
  process.env.CANDIDATE_URL || 'http://localhost:4173'
).replace(/\/+$/, '')
const MAIN_REF_DIR =
  process.env.MAIN_REF_DIR ||
  '/Users/frz/.gemini/antigravity-cli/brain/d4db5f86-2586-42ef-b240-0c182793effe/scratch/main-ref'
const RUNS = 5

const ROUTES = ['/', '/showcase', '/templates', '/sponsor']

function sha256(text) {
  return createHash('sha256').update(text).digest('hex')
}

function summarize(values, unit) {
  const sorted = [...values].sort((a, b) => a - b)
  return {
    median: Number(sorted[Math.floor(sorted.length / 2)].toFixed(2)),
    min: Number(sorted[0].toFixed(2)),
    max: Number(sorted[sorted.length - 1].toFixed(2)),
    runs: values.length,
    unit,
  }
}

function pairedBootstrapCi95(baseVals, candVals, iterations = 2000) {
  const n = Math.min(baseVals.length, candVals.length)
  let seed = 0x12345678
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const ratios = []
  for (let b = 0; b < iterations; b++) {
    const sb = []
    const sc = []
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rand() * n)
      sb.push(baseVals[idx])
      sc.push(candVals[idx])
    }
    sb.sort((a, b2) => a - b2)
    sc.sort((a, b2) => a - b2)
    const mb = sb[Math.floor(n / 2)]
    const mc = sc[Math.floor(n / 2)]
    if (mc > 0) ratios.push(mb / mc)
  }
  ratios.sort((a, b) => a - b)
  const low = ratios[Math.floor(ratios.length * 0.025)] ?? 1
  const high = ratios[Math.floor(ratios.length * 0.975)] ?? 1
  return [Number(low.toFixed(2)), Number(high.toFixed(2))]
}

async function measureLibraryAB() {
  const files = [
    'dist/lenis.mjs',
    'dist/lenis.min.js',
    'dist/lenis-snap.mjs',
    'dist/lenis-snap.min.js',
    'dist/lenis-react.mjs',
    'dist/lenis-vue.mjs',
    'dist/lenis-vue-nuxt.mjs',
    'dist/lenis.css',
  ]
  const sizeOf = (dir, rel) => {
    const buf = readFileSync(resolve(dir, rel))
    return {
      rawBytes: buf.byteLength,
      gzipBytes: gzipSync(buf, { level: 9 }).byteLength,
      brotliBytes: brotliCompressSync(buf, {
        params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
      }).byteLength,
    }
  }

  const artifacts = {}
  for (const rel of files) {
    artifacts[rel] = {
      main: sizeOf(MAIN_REF_DIR, rel),
      nulla: sizeOf(process.cwd(), rel),
    }
  }
  artifacts['dist/lenis-sync.mjs'] = {
    main: null,
    nulla: sizeOf(process.cwd(), 'dist/lenis-sync.mjs'),
  }

  // Alternating A/B hot-path timing (5 runs each)
  const mainAnimMod = await import(
    resolve(MAIN_REF_DIR, 'packages/core/src/animate.ts')
  )
  const nullaAnimMod = await import(
    resolve(process.cwd(), 'packages/core/src/animate.ts')
  )
  const mainEmitMod = await import(
    resolve(MAIN_REF_DIR, 'packages/core/src/emitter.ts')
  )
  const nullaEmitMod = await import(
    resolve(process.cwd(), 'packages/core/src/emitter.ts')
  )

  const runAnimate = (AnimCls) => {
    const a = new AnimCls()
    const t0 = performance.now()
    a.fromTo(0, 10000, { lerp: 0.1 })
    for (let i = 0; i < 200_000; i++) {
      a.advance(0.016)
      if (!a.isRunning) a.fromTo(0, 10000, { lerp: 0.1 })
    }
    return performance.now() - t0
  }

  const runEmitEmpty = (EmitCls) => {
    const e = new EmitCls()
    const t0 = performance.now()
    for (let i = 0; i < 500_000; i++) e.emit('scroll', i)
    return performance.now() - t0
  }

  const runEmitOne = (EmitCls) => {
    const e = new EmitCls()
    let sink = 0
    e.on('scroll', (v) => {
      sink += v
    })
    const t0 = performance.now()
    for (let i = 0; i < 500_000; i++) e.emit('scroll', i)
    if (sink === -1) console.log(sink)
    return performance.now() - t0
  }

  // Warmup both
  runAnimate(mainAnimMod.Animate)
  runAnimate(nullaAnimMod.Animate)
  runEmitEmpty(mainEmitMod.Emitter)
  runEmitEmpty(nullaEmitMod.Emitter)
  runEmitOne(mainEmitMod.Emitter)
  runEmitOne(nullaEmitMod.Emitter)

  const rawLibLogs = []
  const collectAB = (name, fnA, fnB) => {
    const aVals = []
    const bVals = []
    for (let i = 0; i < RUNS; i++) {
      const a = fnA()
      const b = fnB()
      aVals.push(a)
      bVals.push(b)
      rawLibLogs.push(
        JSON.stringify({
          benchmark: name,
          build: 'main',
          run: i + 1,
          ms: Number(a.toFixed(4)),
        }),
        JSON.stringify({
          benchmark: name,
          build: 'nulla',
          run: i + 1,
          ms: Number(b.toFixed(4)),
        })
      )
    }
    const sumA = summarize(aVals, 'ms')
    const sumB = summarize(bVals, 'ms')
    const ci95 = pairedBootstrapCi95(aVals, bVals)
    const speedup = Number(
      (sumA.median / Math.max(sumB.median, 0.0001)).toFixed(2)
    )
    return { main: sumA, nulla: sumB, speedup, ci95 }
  }

  const hotPaths = {
    animateLerp200k: collectAB(
      'animateLerp200k',
      () => runAnimate(mainAnimMod.Animate),
      () => runAnimate(nullaAnimMod.Animate)
    ),
    emitNoListeners500k: collectAB(
      'emitNoListeners500k',
      () => runEmitEmpty(mainEmitMod.Emitter),
      () => runEmitEmpty(nullaEmitMod.Emitter)
    ),
    emitOneListener500k: collectAB(
      'emitOneListener500k',
      () => runEmitOne(mainEmitMod.Emitter),
      () => runEmitOne(nullaEmitMod.Emitter)
    ),
  }

  return { artifacts, hotPaths, rawLibLogs }
}

async function probeOnce(context, url) {
  const page = await context.newPage()
  const client = await context.newCDPSession(page)
  await client.send('Network.enable')
  await client.send('Performance.enable')

  const reqs = new Map()
  client.on('Network.responseReceived', (e) => {
    reqs.set(e.requestId, {
      type: e.type,
      encoded: 0,
      url: e.response.url,
    })
  })
  client.on('Network.loadingFinished', (e) => {
    const r = reqs.get(e.requestId)
    if (r) r.encoded = e.encodedDataLength
  })

  await page.addInitScript(() => {
    window.__m = { lcp: 0, cls: 0, fcp: 0, inp: 0 }
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint')
          window.__m.fcp = entry.startTime
      }
    }).observe({ type: 'paint', buffered: true })
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__m.lcp = entry.startTime
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true })
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__m.cls += entry.value
      }
    }).observe({ type: 'layout-shift', buffered: true })
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.interactionId || entry.name === 'keydown') {
            window.__m.inp = Math.max(window.__m.inp, entry.duration)
          }
        }
      }).observe({ type: 'event', buffered: true, durationThreshold: 0 })
    } catch {
      // event timing unsupported
    }
  })

  await page.goto(url, { waitUntil: 'load', timeout: 30000 })
  await page.waitForTimeout(900)

  // Measure first interaction latency using benign Shift key via CDP (matching Nulla web driver)
  const interactionStart = performance.now()
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Shift',
    code: 'ShiftLeft',
    windowsVirtualKeyCode: 16,
  })
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Shift',
    code: 'ShiftLeft',
    windowsVirtualKeyCode: 16,
  })
  const syntheticInteractionMs = Math.max(
    1,
    performance.now() - interactionStart
  )
  await page.waitForTimeout(100)

  const perfMetrics = await client.send('Performance.getMetrics')
  const map = Object.fromEntries(
    perfMetrics.metrics.map((m) => [m.name, m.value])
  )
  const vitals = await page.evaluate(() => window.__m)
  const interactionMs = vitals.inp > 0 ? vitals.inp : syntheticInteractionMs

  let compressedTransfer = 0
  let compressedJavaScript = 0
  let jsRequests = 0
  for (const r of reqs.values()) {
    compressedTransfer += r.encoded
    if (r.type === 'Script') {
      compressedJavaScript += r.encoded
      jsRequests++
    }
  }

  await page.close()
  return {
    mainContentVisible: Math.max(vitals.lcp || vitals.fcp || 1, 1),
    firstInteractionResponse: Math.max(interactionMs, 1),
    layoutShift: Number((vitals.cls || 0).toFixed(4)),
    compressedJavaScript,
    compressedTransfer,
    javaScriptExecution: Number(((map.ScriptDuration || 0) * 1000).toFixed(2)),
    requests: reqs.size,
    jsRequests,
  }
}

async function measureWebAB() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl'],
  })
  const rawLogs = []
  const routeResults = {}
  const comparisons = {}

  try {
    for (const route of ROUTES) {
      routeResults[route] = {
        cold: { original: { content: {} }, live: { content: {} } },
        warm: { original: { content: {} }, live: { content: {} } },
      }

      const samples = {
        cold: { original: [], live: [] },
        warm: { original: [], live: [] },
      }

      // Alternating A, B, A, B across 5 pairs
      for (let i = 0; i < RUNS; i++) {
        for (const [buildKey, baseUrl] of [
          ['original', ORIGINAL_BASE],
          ['live', CANDIDATE_BASE],
        ]) {
          const url = `${baseUrl}${route}`
          const ctx = await browser.newContext({
            viewport: { width: 1440, height: 900 },
          })
          const cold = await probeOnce(ctx, url)
          const warm = await probeOnce(ctx, url)
          await ctx.close()

          samples.cold[buildKey].push(cold)
          samples.warm[buildKey].push(warm)
          rawLogs.push(
            JSON.stringify({
              recordedAt: new Date().toISOString(),
              profileId: 'desktop-chromium',
              route,
              cache: 'cold',
              build: buildKey,
              runIndex: i + 1,
              metrics: cold,
            }),
            JSON.stringify({
              recordedAt: new Date().toISOString(),
              profileId: 'desktop-chromium',
              route,
              cache: 'warm',
              build: buildKey,
              runIndex: i + 1,
              metrics: warm,
            })
          )
        }
      }

      const toContentMetrics = (arr) => ({
        mainContentVisible: summarize(
          arr.map((x) => x.mainContentVisible),
          'ms'
        ),
        firstInteractionResponse: summarize(
          arr.map((x) => x.firstInteractionResponse),
          'ms'
        ),
        layoutShift: {
          value: summarize(
            arr.map((x) => x.layoutShift),
            'score'
          ).median,
          unit: 'score',
        },
        compressedJavaScript: {
          value: Math.round(
            summarize(
              arr.map((x) => x.compressedJavaScript),
              'bytes'
            ).median
          ),
          unit: 'bytes',
        },
        compressedTransfer: {
          value: Math.round(
            summarize(
              arr.map((x) => x.compressedTransfer),
              'bytes'
            ).median
          ),
          unit: 'bytes',
        },
        javaScriptExecution: {
          value: summarize(
            arr.map((x) => x.javaScriptExecution),
            'ms'
          ).median,
          unit: 'ms',
        },
        requests: {
          value: Math.round(
            summarize(
              arr.map((x) => x.requests),
              'count'
            ).median
          ),
          unit: 'count',
        },
      })

      routeResults[route].cold.original.content = toContentMetrics(
        samples.cold.original
      )
      routeResults[route].cold.live.content = toContentMetrics(
        samples.cold.live
      )
      routeResults[route].warm.original.content = toContentMetrics(
        samples.warm.original
      )
      routeResults[route].warm.live.content = toContentMetrics(
        samples.warm.live
      )

      comparisons[route] = {
        coldJsBytes: {
          before:
            routeResults[route].cold.original.content.compressedJavaScript
              .value,
          after:
            routeResults[route].cold.live.content.compressedJavaScript.value,
        },
        coldJsExecMs: {
          before:
            routeResults[route].cold.original.content.javaScriptExecution.value,
          after:
            routeResults[route].cold.live.content.javaScriptExecution.value,
          ci95: pairedBootstrapCi95(
            samples.cold.original.map((x) => x.javaScriptExecution),
            samples.cold.live.map((x) => x.javaScriptExecution)
          ),
        },
        coldLcpMs: {
          before:
            routeResults[route].cold.original.content.mainContentVisible.median,
          after:
            routeResults[route].cold.live.content.mainContentVisible.median,
          ci95: pairedBootstrapCi95(
            samples.cold.original.map((x) => x.mainContentVisible),
            samples.cold.live.map((x) => x.mainContentVisible)
          ),
        },
        coldRequests: {
          before: routeResults[route].cold.original.content.requests.value,
          after: routeResults[route].cold.live.content.requests.value,
        },
        coldTransferBytes: {
          before:
            routeResults[route].cold.original.content.compressedTransfer.value,
          after: routeResults[route].cold.live.content.compressedTransfer.value,
        },
      }
    }
  } finally {
    await browser.close()
  }

  return { routeResults, rawLogs, comparisons }
}

mkdirSync(resolve(process.cwd(), '.nulla/evidence'), { recursive: true })

const lib = await measureLibraryAB()
const libLogText = `${lib.rawLibLogs.join('\n')}\n`
writeFileSync(
  resolve(process.cwd(), '.nulla/evidence/bench-raw-library.jsonl'),
  libLogText
)
writeFileSync(
  resolve(process.cwd(), '.nulla/evidence/library-ab.json'),
  `${JSON.stringify({ measuredAt: new Date().toISOString(), ...lib, rawLibLogs: undefined }, null, 2)}\n`
)

const web = await measureWebAB()
const webLogText = `${web.rawLogs.join('\n')}\n`
const webLogRel = '.nulla/evidence/bench-raw-web.jsonl'
writeFileSync(resolve(process.cwd(), webLogRel), webLogText)

const benchmarkDoc = {
  schemaVersion: '2.0',
  project: 'lenis',
  nullaRevision: NULLA_REVISION,
  builds: {
    original: {
      revision: 'lenis-website-main',
      url: ORIGINAL_BASE,
      role: 'baseline',
    },
    live: {
      revision: 'nulla',
      url: CANDIDATE_BASE,
      role: 'candidate',
    },
  },
  profiles: {
    'desktop-chromium': {
      measuredAt: new Date().toISOString(),
      warmedUp: true,
      rawLog: {
        path: webLogRel,
        sha256: sha256(webLogText),
      },
      device: {
        floor: 'Desktop Chromium (unthrottled local macOS host)',
        model: `${platform()} ${arch()} (${cpus()[0]?.model ?? 'unknown'})`,
        kind: 'physical',
        energyMethod: 'proxy-only',
      },
      routes: web.routeResults,
    },
  },
  notes:
    'Alternating 5-pair A/B comparison of live https://lenis.dev (Next.js + React + Three.js + GSAP) vs clean-room Nulla deployment on the same Vercel CDN edge, plus alternating 5-pair library microbenchmarks archived in .nulla/evidence/library-ab.json.',
}

writeFileSync(
  resolve(process.cwd(), '.nulla/benchmark.json'),
  `${JSON.stringify(benchmarkDoc, null, 2)}\n`
)

console.log(
  JSON.stringify(
    {
      original: ORIGINAL_BASE,
      candidate: CANDIDATE_BASE,
      webComparisons: web.comparisons,
      libraryHotPaths: lib.hotPaths,
      libraryArtifacts: lib.artifacts,
    },
    null,
    2
  )
)
