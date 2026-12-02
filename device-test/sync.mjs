// Scroll sync, measured on the screen: records the Pixel's display while a system-level swipe
// scrolls the test page, then reads each video frame. The DOM draws the left half of every row's
// bar (red), a fixed canvas redrawn from the scroll value draws the right half (blue). The offset
// between the two halves is how far the canvas trails the page, frame by frame: 0 when the scroll
// runs on the main thread (Lenis), a frame or more of travel when the browser scrolls by itself.
//
//   node sync.mjs --base http://localhost:5700 --serial <adb serial> --chromedriver <path> [--adb <path>]
//                 [--builds native,main,main-ios,v2,v2-ios] [--gestures drag,flick-med,flick-fast] [--keep]
//   node sync.mjs --video <file> --width <page width in CSS px>      analyze one recording
//
// Needs ffmpeg and ffprobe on PATH. Recordings go to ./sync-recordings and are deleted after the
// analysis unless --keep is passed; the copy on the phone is always deleted.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const BAR = 20 // CSS px, the height of a bar in index.html
const isRed = (r, g, b) => r > 140 && r - Math.max(g, b) > 70
const isBlue = (r, g, b) => b > 140 && b - Math.max(r, g) > 70

// the centers (video px) of the complete bars of one color in one column of a frame
function bars(frame, height, column, match, scale) {
  const out = []
  let start = -1
  for (let y = 0; y <= height; y++) {
    const i = (y * 4 + column) * 3
    const on = y < height && match(frame[i], frame[i + 1], frame[i + 2])
    if (on && start < 0) start = y
    if (!on && start >= 0) {
      const size = y - start
      // a bar cut by the header or the footer is shorter: skip it
      if (Math.abs(size - BAR * scale) <= Math.max(3, BAR * scale * 0.15)) out.push((start + y) / 2)
      start = -1
    }
  }
  return out
}

/** Offsets (CSS px) between the canvas half and the DOM half of the bars, for every frame of a recording */
export function measure(file, cssWidth) {
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file])
  const [width, height] = String(probe).trim().split(',').map(Number)
  const scale = width / cssWidth
  const xa = Math.round(width * 0.25)
  const xb = Math.round(width * 0.75)
  // two columns (the least a subsampled video can crop) in each half, side by side: 4 × height px per frame
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-filter_complex', `[0:v]crop=2:${height}:${xa}:0[a];[0:v]crop=2:${height}:${xb}:0[b];[a][b]hstack`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { maxBuffer: 2 ** 31 - 1 }
  )
  const size = height * 4 * 3
  const frames = []
  let previous
  for (let at = 0; at + size <= raw.length; at += size) {
    const frame = raw.subarray(at, at + size)
    const red = bars(frame, height, 0, isRed, scale)
    const blue = bars(frame, height, 2, isBlue, scale)
    if (red.length === 0 || blue.length === 0) continue
    // each DOM bar against the nearest canvas bar (bars are 100px apart, so a trail over 50px wraps)
    const offsets = red.map((y) => blue.reduce((best, b) => (Math.abs(b - y) < Math.abs(best - y) ? b : best)) - y)
    const offset = offsets.sort((a, b) => a - b)[Math.floor(offsets.length / 2)] / scale
    // the page's travel since the previous frame, from the DOM bars (modulo the 100px between bars)
    let step = 0
    if (previous !== undefined) {
      step = (((red[0] - previous) / scale + 50) % 100 + 100) % 100 - 50
    }
    previous = red[0]
    frames.push({ offset, step })
  }
  const moving = frames.filter((f) => Math.abs(f.step) > 0.75)
  const abs = moving.map((f) => Math.abs(f.offset)).sort((a, b) => a - b)
  const round = (n) => Math.round(n * 10) / 10
  return {
    frames: frames.length,
    moving: moving.length,
    maxOffset: abs.length ? round(abs.at(-1)) : null,
    p95Offset: abs.length ? round(abs[Math.floor(abs.length * 0.95)]) : null,
    meanOffset: abs.length ? round(abs.reduce((a, b) => a + b, 0) / abs.length) : null,
    // frames where the two halves are more than 1.5px apart while the page moves
    apart: moving.filter((f) => Math.abs(f.offset) > 1.5).length,
    fastestStep: moving.length ? round(Math.max(...moving.map((f) => Math.abs(f.step)))) : null,
  }
}

export const line = (label, s) =>
  `${label.padEnd(24)} frames=${s.frames} moving=${s.moving} apart(>1.5px)=${s.apart} offset mean=${s.meanOffset}px p95=${s.p95Offset}px max=${s.maxOffset}px fastest step=${s.fastestStep}px/frame`

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') ? true : (all[i + 1] ?? true)])
    return acc
  }, [])
)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (args.video) {
    console.log(line(String(args.video), measure(String(args.video), Number(args.width ?? 412))))
  } else {
    await pixel()
  }
}

async function pixel() {
  const BASE = args.base
  if (!(BASE && args.serial && args.chromedriver)) throw new Error('--base, --serial and --chromedriver are required')
  const ADB = args.adb ?? 'adb'
  const adb = (...rest) => execFileSync(ADB, ['-s', args.serial, ...rest], { stdio: 'pipe' })
  const BUILDS = String(args.builds ?? 'native,main,main-ios,v2,v2-ios').split(',')
  // [from, to, duration]: CSS px from the top of the page area, ms. `drag` is a held finger, slow.
  const GESTURES = {
    drag: [600, 250, 900],
    'flick-med': [560, 360, 110],
    'flick-fast': [620, 220, 100],
  }
  const NAMES = String(args.gestures ?? Object.keys(GESTURES).join(',')).split(',')
  const top = Number(args.top ?? 110)
  const DIR = fileURLToPath(new URL('./sync-recordings/', import.meta.url))
  mkdirSync(DIR, { recursive: true })
  const REMOTE = '/sdcard/lenis-sync.mp4'

  const WDIO_HOME = args.wdio ?? join(homedir(), '.cache', 'test-devices', 'wdio-mcp')
  const require = createRequire(join(WDIO_HOME, 'package.json'))
  let remote
  try {
    ;({ remote } = await import(pathToFileURL(require.resolve('webdriverio')).href))
  } catch {
    ;({ remote } = require('webdriverio'))
  }
  const browser = await remote({
    logLevel: 'warn',
    capabilities: {
      browserName: 'chrome',
      'wdio:chromedriverOptions': { binary: args.chromedriver },
      'goog:chromeOptions': { androidPackage: 'com.android.chrome', androidDeviceSerial: args.serial },
    },
  })
  const out = []
  try {
    for (const name of NAMES) {
      const [from, to, duration] = GESTURES[name]
      console.log(`\n== ${name}: finger ${((from - to) / duration).toFixed(2)}px/ms`)
      for (const build of BUILDS) {
        const label = `${name} ${build}`
        try {
          await browser.url(`${BASE}/index.html?build=${build}&start=3000&run=${Date.now()}`)
          await browser.waitUntil(() => browser.execute(() => window.__ready === true), { timeout: 15000 })
          await browser.pause(500)
          const { dpr, width } = await browser.execute(() => ({ dpr: devicePixelRatio, width: innerWidth }))
          const recording = spawn(ADB, ['-s', args.serial, 'shell', 'screenrecord', '--time-limit', '6', '--bit-rate', '20000000', REMOTE], { stdio: 'ignore' })
          const done = new Promise((resolve) => recording.on('exit', resolve))
          await browser.pause(1000)
          const x = String(Math.round(200 * dpr))
          const y = (css) => String(Math.round((css + top) * dpr))
          adb('shell', 'input', 'swipe', x, y(from), x, y(to), String(duration))
          await done
          await browser.pause(500)
          const file = join(DIR, `${name}-${build}.mp4`)
          adb('pull', REMOTE, file)
          adb('shell', 'rm', '-f', REMOTE)
          const s = measure(file, width)
          if (!args.keep) rmSync(file, { force: true })
          out.push({ gesture: name, build, ...s })
          console.log(line(label, s))
        } catch (error) {
          console.log(`${label.padEnd(24)} ERROR ${error.message}`)
          out.push({ gesture: name, build, error: String(error.message) })
        }
      }
    }
  } finally {
    try {
      adb('shell', 'rm', '-f', REMOTE)
    } catch {}
    writeFileSync(new URL('./sync-results-pixel.json', import.meta.url), JSON.stringify(out))
    await browser.deleteSession().catch(() => {})
  }
}
