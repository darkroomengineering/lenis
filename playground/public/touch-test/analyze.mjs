// Shared by run.mjs (real devices) and local.mjs (Chromium): turns one page report into numbers.

// fluid-scroll's Recurrence velocity tracker over the last four [time, position] points
export function recurrence(points) {
  const last = points.slice(-4)
  const speeds = []
  for (let i = 1; i < last.length; i++) {
    const dt = last[i][0] - last[i - 1][0]
    if (dt > 0) speeds.push((last[i][1] - last[i - 1][1]) / dt)
  }
  if (speeds.length === 0) return 0
  if (speeds.length === 1) return speeds[0]
  let previous
  let current
  for (let i = 1; i < speeds.length; i++) {
    const speed = 0.4 * speeds[i - 1] + 0.6 * speeds[i]
    if (current === undefined) current = speed
    else {
      previous = current
      current = 0.8 * current + 0.2 * speed
    }
  }
  return previous === undefined ? current : 0.75 * previous + 0.25 * current
}

export const CURVE_TIMES = [50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000]
const round = (n, d = 0) => (Number.isFinite(n) ? Number(n.toFixed(d)) : null)

export function analyze(report) {
  const { frames, touches } = report
  const end = touches.findLast((t) => t[0] === 'touchend' || t[0] === 'touchcancel')
  const moves = touches.filter((t) => t[0] === 'touchmove')
  const startTouch = touches.find((t) => t[0] === 'touchstart')
  const out = {
    build: report.build,
    moves: moves.length,
    prevented: moves.filter((t) => t[4]).length,
    notCancelable: moves.filter((t) => !t[3]).length,
    minY: Math.min(...frames.map((f) => f[1])),
    maxY: Math.max(...frames.map((f) => f[1])),
    max: report.max,
    loads: report.loads,
  }
  if (!end || frames.length === 0) return { ...out, error: 'no touchend seen' }
  const tEnd = end[1]
  out.lastMoveGap = moves.length ? round(tEnd - moves.at(-1)[1], 1) : null
  // the finger's speed as Lenis would estimate it (px/ms, positive = scrolling down the page)
  const points = [startTouch, ...moves].filter(Boolean).map((t) => [t[1], -t[2]])
  out.fingerV = round(recurrence(points), 3)
  // its plain speed over the last 3 moves
  if (moves.length >= 4) {
    const a = moves.at(-4)
    const b = moves.at(-1)
    out.fingerVLinear = round(-(b[2] - a[2]) / (b[1] - a[1]), 3)
  }

  const before = frames.findLast((f) => f[0] <= tEnd) ?? frames[0]
  const after = frames.filter((f) => f[0] > tEnd)
  const yStart = frames[0][1]
  const yRelease = before[1]
  const yFinal = frames.at(-1)[1]
  out.yStart = round(yStart)
  out.dragPx = round(yRelease - yStart)
  out.flingPx = round(yFinal - yRelease)
  let tStop = tEnd
  for (let i = 1; i < after.length; i++) if (after[i][1] !== after[i - 1][1]) tStop = after[i][0]
  out.flingMs = round(tStop - tEnd)
  out.yFinal = round(yFinal)

  // decay fit over the glide: ln|v| is linear in t when v(t) = v0 · rate^t.
  // Speeds over ~50ms windows and above 0.2px/ms, as scrollY comes in whole px.
  const seq = [before, ...after]
  const xs = []
  const ys = []
  for (let i = 0, j = 0; i < seq.length; i = j) {
    j = i + 1
    while (j < seq.length && seq[j][0] - seq[i][0] < 50) j++
    if (j >= seq.length) break
    const v = (seq[j][1] - seq[i][1]) / (seq[j][0] - seq[i][0])
    if (Math.abs(v) < 0.2) continue
    xs.push((seq[j][0] + seq[i][0]) / 2 - tEnd)
    ys.push(Math.log(Math.abs(v)))
  }
  if (xs.length >= 4) {
    const n = xs.length
    const mx = xs.reduce((a, b) => a + b) / n
    const my = ys.reduce((a, b) => a + b) / n
    let sxy = 0
    let sxx = 0
    for (let i = 0; i < n; i++) {
      sxy += (xs[i] - mx) * (ys[i] - my)
      sxx += (xs[i] - mx) ** 2
    }
    const slope = sxy / sxx
    out.fitRate = round(Math.exp(slope), 5)
    out.fitV0 = round(Math.exp(my - slope * mx), 3)
  }
  // where the page is, in px from the release, at these times after it (ms)
  out.curve = CURVE_TIMES.map((ms) => {
    const f = seq.findLast((x) => x[0] <= tEnd + ms) ?? before
    return Math.round(f[1] - yRelease)
  })
  // frame pacing during the glide
  const gaps = []
  for (let i = 1; i < after.length && after[i][0] <= tStop; i++) gaps.push(after[i][0] - after[i - 1][0])
  if (gaps.length) {
    gaps.sort((a, b) => a - b)
    out.frameMs = round(gaps[Math.floor(gaps.length / 2)], 1)
    out.frameMsMax = round(gaps.at(-1), 1)
  }
  return out
}

export const line = (label, s) =>
  `${label.padEnd(30)} ` +
  (s.error
    ? `ERROR ${s.error}`
    : `finger=${s.fingerV}px/ms (linear ${s.fingerVLinear ?? '-'}) gap=${s.lastMoveGap}ms moves=${s.moves}/prevented ${s.prevented}/notCancelable ${s.notCancelable} ` +
      `drag=${s.dragPx}px fling=${s.flingPx}px in ${s.flingMs}ms fit(rate=${s.fitRate ?? '-'} v0=${s.fitV0 ?? '-'}) ` +
      `y:${s.yStart}->${s.yFinal} range[${Math.round(s.minY)},${Math.round(s.maxY)}] max=${Math.round(s.max)} frame=${s.frameMs ?? '-'}/${s.frameMsMax ?? '-'}ms loads=${s.loads} curve=${JSON.stringify(s.curve)}`)

// one finger at x=200; y in CSS px from the top of the viewport. `start`/`fromEnd` place the page first.
export const GESTURES = {
  'flick-gentle': { path: [[560, 0], [500, 130]], start: 3000 },
  'flick-slow': { path: [[560, 0], [460, 120]], start: 3000 },
  'flick-med': { path: [[560, 0], [360, 110]], start: 3000 },
  'flick-fast': { path: [[620, 0], [220, 100]], start: 3000 },
  'flick-xfast': { path: [[640, 0], [200, 70]], start: 3000 },
  // a drag that stops before the finger lifts: no momentum
  'drag-stop': { path: [[560, 0], [300, 500]], hold: 300, start: 3000 },
  // a fast fling that reaches the edge of the page
  'into-top': { path: [[220, 0], [620, 100]], start: 600 },
  'into-bottom': { path: [[620, 0], [220, 100]], fromEnd: 600 },
  // a pull down from the top of the page: rubber band, then pull to refresh
  'pull-top-short': { path: [[250, 0], [400, 300]], hold: 400, start: 0 },
  'pull-top-long': { path: [[200, 0], [640, 600]], hold: 500, start: 0, settle: 3500 },
  'pull-bottom': { path: [[500, 0], [300, 300]], hold: 400, fromEnd: 0 },
  // at the top, a finger that lands with a 3px move downwards, then scrolls down: Lenis keeps it
  'jitter-top': { path: [[400, 0], [403, 30], [220, 120]], start: 0 },
  // at the top, a drag down the page that starts slowly: Lenis takes it from the first move
  'slow-top': { path: [[500, 0], [497, 100], [300, 900]], start: 0 },
}
