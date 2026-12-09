import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const NULLA_REVISION = 'f0d7f42a444b19831d159b8eab5847d345ecfa5b'

const ARTIFACTS = [
  'dist/lenis.mjs',
  'dist/lenis.min.js',
  'dist/lenis-snap.mjs',
  'dist/lenis-snap.min.js',
  'dist/lenis-react.mjs',
  'dist/lenis-vue.mjs',
  'dist/lenis.css',
]

function measureArtifacts() {
  const results = {}
  for (const rel of ARTIFACTS) {
    const abs = path.resolve(rel)
    if (!fs.existsSync(abs)) {
      throw new Error(
        `Missing build artifact: ${rel}. Run "bun run build" first.`
      )
    }
    const buf = fs.readFileSync(abs)
    const gzipBytes = zlib.gzipSync(buf, { level: 9 }).length
    const brotliBytes = zlib.brotliCompressSync(buf, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
    }).length
    results[rel] = {
      rawBytes: buf.length,
      gzipBytes,
      brotliBytes,
    }
  }
  return results
}

function runStats(fn, iterations, runs = 5) {
  // Warmup
  fn(Math.min(1000, iterations))
  const samples = []
  for (let r = 0; r < runs; r++) {
    const t0 = performance.now()
    fn(iterations)
    samples.push(Number((performance.now() - t0).toFixed(3)))
  }
  samples.sort((a, b) => a - b)
  return {
    medianMs: samples[Math.floor(samples.length / 2)],
    minMs: samples[0],
    maxMs: samples[samples.length - 1],
    runs,
    iterations,
  }
}

async function measureHotPaths() {
  const { Animate } = await import('../packages/core/src/animate.ts')
  const { Emitter } = await import('../packages/core/src/emitter.ts')

  const animate = new Animate()
  const animateLerp = runStats((n) => {
    animate.fromTo(0, 10000, { lerp: 0.1 })
    for (let i = 0; i < n; i++) {
      animate.advance(0.016)
      if (!animate.isRunning) animate.fromTo(0, 10000, { lerp: 0.1 })
    }
  }, 200_000)

  const emptyEmitter = new Emitter()
  const emitNoListeners = runStats((n) => {
    for (let i = 0; i < n; i++) {
      emptyEmitter.emit('scroll', i)
    }
  }, 500_000)

  const activeEmitter = new Emitter()
  let sink = 0
  activeEmitter.on('scroll', (v) => {
    sink += v
  })
  const emitOneListener = runStats((n) => {
    for (let i = 0; i < n; i++) {
      activeEmitter.emit('scroll', i)
    }
  }, 500_000)

  if (sink === -1) console.log(sink)

  return { animateLerp, emitNoListeners, emitOneListener }
}

const artifacts = measureArtifacts()
const hotPaths = await measureHotPaths()

const output = {
  project: 'lenis',
  nullaRevision: NULLA_REVISION,
  measuredAt: new Date().toISOString(),
  device: {
    floor:
      'Base iPhone (not measured on device here; measured on local dev host)',
    host: `${os.platform()} ${os.arch()} (${os.cpus()[0]?.model ?? 'unknown'})`,
    real: false,
  },
  artifacts,
  hotPaths,
}

if (process.argv.includes('--write')) {
  fs.writeFileSync('benchmark.json', `${JSON.stringify(output, null, 2)}\n`)
  console.log('Wrote benchmark.json')
} else {
  console.log(JSON.stringify(output, null, 2))
}
