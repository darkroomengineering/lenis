// bun packages/core/src/inertia.check.ts — throws if the release physics drift
import { androidFling, glide, VelocityTracker } from './inertia'

const near = (a: number, b: number, eps: number, what: string) => {
  if (Math.abs(a - b) > eps) throw new Error(`${what}: ${a} !== ${b}`)
}

// 2000px/s at UIScrollView's normal rate lands (2 - 0.01) / -ln(0.998) px away
const fling = glide(2, 0.998)!
near(fling.distance, 1.99 / -Math.log(0.998), 1e-9, 'distance')
near(fling.duration, Math.log(0.005) / Math.log(0.998) / 1000, 1e-9, 'duration')
near(fling.easing(0), 0, 1e-12, 'easing(0)')
near(fling.easing(1), 1, 1e-12, 'easing(1)')
// the glide leaves at the release velocity (px/ms)
const slope =
  (fling.easing(1e-6) * fling.distance) / (1e-6 * fling.duration * 1000)
near(slope, 2, 1e-4, 'initial velocity')
// and follows fluid-scroll's Scroller: offset(t) = v·(rateᵗ − 1) / ln(rate)
for (const t of [16, 100, 500, 1500]) {
  near(
    fling.easing(t / (fling.duration * 1000)) * fling.distance,
    (2 * (0.998 ** t - 1)) / Math.log(0.998),
    1e-9,
    `offset @${t}ms`
  )
}

// cut short by the scroll limit: same launch speed, stops at the limit
const cut = glide(-2, 0.998, 100)!
near(cut.distance, -100, 1e-9, 'room')
near(
  (cut.easing(1e-6) * 100) / (1e-6 * cut.duration * 1000),
  2,
  1e-4,
  'cut velocity'
)
if (glide(2, 0.998, 0) || glide(0.005, 0.998)) throw new Error('no-glide cases')

// a steady 2px/ms finger releases at 2px/ms, at 60Hz and 120Hz alike
for (const dt of [1000 / 60, 1000 / 120]) {
  const tracker = new VelocityTracker()
  tracker.reset(0)
  let t = 0
  for (let i = 0; i < 10; i++) {
    t += dt
    tracker.add(2 * dt, t)
  }
  near(tracker.release(t), 2, 1e-9, `release @${dt}ms`)
  near(tracker.release(t + 41), 0, 0, 'stale release')
}

// the points of fluid-scroll's own test, through its `Recurrence` strategy:
// the last four give the speeds a, b, c (oldest first), and the release is
// 0.75·(0.4a + 0.6b) + 0.25·(0.8·(0.4a + 0.6b) + 0.2·(0.4b + 0.6c))
const reference = new VelocityTracker()
reference.reset(1.53283)
reference.add(376, 3.27537)
reference.add(-100, 5.27733)
reference.add(-122.5, 22.2795)
reference.add(-2, 58.22)
const [a, b, c] = [
  -100 / (5.27733 - 3.27537),
  -122.5 / (22.2795 - 5.27733),
  -2 / (58.22 - 22.2795),
] as const
near(
  reference.release(58.22),
  0.95 * (0.4 * a + 0.6 * b) + 0.05 * (0.4 * b + 0.6 * c),
  1e-9,
  'four points'
)

// one move: its speed, two moves: 0.4·first + 0.6·second
const short = new VelocityTracker()
short.reset(0)
short.add(20, 10)
near(short.release(10), 2, 1e-12, 'one move')
short.add(10, 20)
near(short.release(20), 0.4 * 2 + 0.6 * 1, 1e-12, 'two moves')

// no move at all
const still = new VelocityTracker()
still.reset(0)
near(still.release(10), 0, 0, 'tap')

// Android's LSQ2: a steady finger releases at its speed, a slowing one at the
// speed it has when it lifts (x = 2t − 0.005t², so 2 − 0.01t)
const steady = new VelocityTracker()
const slowing = new VelocityTracker()
steady.reset(0)
slowing.reset(0)
for (let t = 8; t <= 120; t += 8) {
  steady.add(16, t)
  slowing.add(2 * 8 - 0.005 * (t ** 2 - (t - 8) ** 2), t)
}
near(steady.release(120, 'android'), 2, 1e-9, 'lsq2 steady')
near(slowing.release(120, 'android'), 2 - 0.01 * 120, 1e-9, 'lsq2 slowing')
near(steady.release(161, 'android'), 0, 0, 'lsq2 stale')

// two moves at the same time are one position: a parabola through a vertical
// step came out at -4 px/ms here, a fling the wrong way
const same = new VelocityTracker()
same.reset(0)
same.add(20.1, 16.3)
same.add(10.6, 16.3)
near(same.release(16.3, 'android'), 30.7 / 16.3, 1e-9, 'lsq2 same time')
near(same.release(16.3, 'ios'), 30.7 / 16.3, 1e-9, 'recurrence same time')
// and times a rounding error apart, which no equality check catches
const close = new VelocityTracker()
close.reset(0)
close.add(20.1, 16.3)
close.add(10.6, 16.3 + 1e-9)
const closeVelocity = close.release(16.3 + 1e-9, 'android')
if (!(closeVelocity > 0 && closeVelocity < 4)) {
  throw new Error(`lsq2 close times: ${closeVelocity}`)
}
// a first move without a touchstart before it is the first sample
const bare = new VelocityTracker()
bare.add(10, 5)
bare.add(10, 10)
near(bare.release(10, 'android'), 2, 1e-9, 'lsq2 without reset')
// a pause longer than 40ms forgets what came before it
steady.add(1, 170)
steady.add(1, 180)
near(steady.release(180, 'android'), 0.1, 1e-12, 'after a pause')

// Android's Scroller: 1820px/s flings about 550px in 863ms, 4000px/s about
// 2157px in 1541ms, leaving at the release velocity
for (const [velocity, distance, duration] of [
  [1.82, 550, 863],
  [-4, -2157, 1541],
] as const) {
  const android = androidFling(velocity)!
  near(android.distance, distance, 1, `android distance @${velocity}`)
  near(android.duration * 1000, duration, 1, `android duration @${velocity}`)
  near(android.easing(0), 0, 1e-6, 'android easing(0)')
  near(android.easing(1), 1, 1e-6, 'android easing(1)')
  near(
    (android.easing(1e-4) * android.distance) /
      (1e-4 * android.duration * 1000),
    velocity,
    0.01,
    'android initial velocity'
  )
}
// cut short by the scroll limit: same curve, stops at the limit
const whole = androidFling(4)!
const part = androidFling(4, 500)!
near(part.distance, 500, 1e-9, 'android room')
near(
  part.easing(0.5) * 500,
  whole.easing((0.5 * part.duration) / whole.duration) * whole.distance,
  0.01,
  'android cut curve'
)
if (androidFling(0.04) || androidFling(2, 0)) {
  throw new Error('android no-fling cases')
}
// capped at 8000px/s
near(androidFling(20)!.distance, androidFling(8)!.distance, 0, 'android cap')

console.log('inertia ok')
