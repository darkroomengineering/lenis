// Drives the Lenis iOS touch test page with REAL touches (WebDriver pointer actions, pointerType "touch").
// Run after devices-up prints READY and serve.mjs is up.
//
//   node run.mjs --base http://<PC LAN IP>:5700                       iPhone, every build and gesture
//   node run.mjs --base http://localhost:5700 --device pixel --serial <adb serial> --chromedriver <path>
//   node run.mjs --base http://localhost:5700 --device pixel --serial … --chromedriver … --input adb
//       the same gestures as system-level swipes (`adb shell input swipe`): chromedriver sends a
//       pointerMove as one jump, which is not a flick. `--top 110` is the CSS px from the top of the
//       screen to the top of the page (status bar + toolbar), `--adb <path>` the adb binary.
//   node run.mjs --base … --builds native,v2-ios --gestures flick-med,into-top --repeat 3
//   node run.mjs --base … --builds main-ios,v2-ios --query elastic=1     the elastic edges prototype
//
// Prints one line per run and writes runner-results-<device>.json (summaries, plus traces with --traces).
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { analyze, GESTURES, line } from './analyze.mjs'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') ? true : (all[i + 1] ?? true)])
    return acc
  }, [])
)
const BASE = args.base
if (!BASE) throw new Error('--base http://<host>:<port> is required')
const DEVICE = args.device ?? 'iphone'
const REPEAT = Number(args.repeat ?? 2)
const BUILDS = String(args.builds ?? 'native,main,main-ios,v2,v2-ios').split(',')
const NAMES = String(args.gestures ?? Object.keys(GESTURES).join(',')).split(',')

// webdriverio lives in the wdio-mcp install the device testing station uses
const WDIO_HOME = args.wdio ?? join(homedir(), '.cache', 'test-devices', 'wdio-mcp')
const require = createRequire(join(WDIO_HOME, 'package.json'))
let remote
try {
  ;({ remote } = await import(pathToFileURL(require.resolve('webdriverio')).href))
} catch {
  ;({ remote } = require('webdriverio'))
}

const CAPS = {
  iphone: {
    hostname: '127.0.0.1',
    port: 4446,
    capabilities: { browserName: 'safari', platformName: 'iOS', 'safari:deviceType': 'iPhone' },
  },
  pixel: {
    capabilities: {
      browserName: 'chrome',
      'wdio:chromedriverOptions': { binary: args.chromedriver },
      'goog:chromeOptions': { androidPackage: 'com.android.chrome', androidDeviceSerial: args.serial },
    },
  },
}[DEVICE]

const actionsFor = ({ path, hold = 0 }) => {
  const [[y0], ...rest] = path
  return [
    { type: 'pointerMove', duration: 0, x: 200, y: y0, origin: 'viewport' },
    { type: 'pointerDown', button: 0 },
    { type: 'pause', duration: 40 },
    ...rest.map(([y, duration]) => ({ type: 'pointerMove', duration, x: 200, y, origin: 'viewport' })),
    ...(hold ? [{ type: 'pause', duration: hold }] : []),
    { type: 'pointerUp', button: 0 },
  ]
}

// a swipe by the system: real touches, interpolated by Android, lifted at full speed (no hold)
const adbSwipe = ({ path }, dpr) => {
  const top = Number(args.top ?? 110)
  const y = (css) => String(Math.round((css + top) * dpr))
  const x = String(Math.round(200 * dpr))
  const [[from], [to, duration]] = path
  execFileSync(args.adb ?? 'adb', ['-s', args.serial, 'shell', 'input', 'swipe', x, y(from), x, y(to), String(duration)], { stdio: 'pipe' })
}

const browser = await remote({ logLevel: 'warn', ...CAPS })
const out = []
try {
  for (const name of NAMES) {
    const gesture = GESTURES[name]
    if (!gesture) throw new Error(`unknown gesture ${name}`)
    const nominal = (gesture.path[0][0] - gesture.path.at(-1)[0]) / gesture.path.at(-1)[1]
    console.log(`\n== ${name}: finger ${nominal.toFixed(2)}px/ms${gesture.hold ? `, held ${gesture.hold}ms before lifting` : ''}`)
    for (const build of BUILDS) {
      for (let i = 0; i < REPEAT; i++) {
        const place = gesture.fromEnd !== undefined ? `fromEnd=${gesture.fromEnd}` : `start=${gesture.start}`
        const url = `${BASE}/index.html?build=${build}&${place}${args.query ? `&${args.query}` : ''}&run=${Date.now()}`
        const label = `${name} ${build}`
        try {
          await browser.url(url)
          await browser.waitUntil(() => browser.execute(() => window.__ready === true), { timeout: 15000 })
          await browser.pause(500)
          const loadsBefore = await browser.execute(() => Number(sessionStorage.loads))
          await browser.execute(() => window.__clear())
          if (args.input === 'adb') {
            adbSwipe(gesture, await browser.execute(() => devicePixelRatio))
          } else {
            await browser.performActions([
              { type: 'pointer', id: 'finger1', parameters: { pointerType: 'touch' }, actions: actionsFor(gesture) },
            ])
            await browser.releaseActions().catch(() => {})
          }
          // until the page has rested for 700ms (8s at most), or the time a reload needs
          if (gesture.settle) await browser.pause(gesture.settle)
          await browser
            .waitUntil(() => browser.execute(() => window.__ready === true && window.__idleFor() > 700), { timeout: 8000 })
            .catch(() => {})
          const report = await browser.execute(() => window.__report())
          const s = analyze(report)
          s.reloaded = report.loads > loadsBefore
          out.push({ device: DEVICE, gesture: name, nominal, ...s, ...(args.traces ? { frames: report.frames, touches: report.touches } : {}) })
          console.log(line(label, s) + (s.reloaded ? ' RELOADED' : ''))
          if (i === 0 && build === BUILDS[0] && name === NAMES[0]) console.log(`   ua: ${report.ua} dpr=${report.dpr} innerHeight=${report.innerHeight}`)
        } catch (error) {
          console.log(`${label.padEnd(30)} ERROR ${error.message}`)
          out.push({ device: DEVICE, gesture: name, build, error: String(error.message) })
        }
      }
    }
  }
} finally {
  writeFileSync(new URL(`./runner-results-${DEVICE}.json`, import.meta.url), JSON.stringify(out))
  await browser.deleteSession().catch(() => {})
}
