export interface OklchColor {
  l: number
  c: number
  h: number
}

export function oklch(hex: string): OklchColor {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, bb),
    h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360,
  }
}

const HUE_SWATCHES = [
  { name: 'red', label: 'Red', background: '#ef4444', to: 38 },
  { name: 'orange', label: 'Orange', background: '#f97316', to: 70 },
  { name: 'yellow', label: 'Yellow', background: '#facc15', to: 120 },
  { name: 'green', label: 'Green', background: '#22c55e', to: 190 },
  { name: 'blue', label: 'Blue', background: '#3b82f6', to: 285 },
  { name: 'purple', label: 'Purple', background: '#a855f7', to: 345 },
] as const

export const SWATCHES = [
  {
    name: 'black-white',
    label: 'Black & white',
    background: 'linear-gradient(135deg, #fff 50%, #000 50%)',
  },
  ...HUE_SWATCHES,
] as const

export type Swatch = (typeof SWATCHES)[number]['name']

const MIN_CHROMA = 0.05

export function hueOf(hex: string): Swatch | null {
  const { c, h } = oklch(hex)
  if (c < MIN_CHROMA) return null
  return HUE_SWATCHES.find(({ to }) => h < to)?.name ?? 'red'
}

export function swatchRank(palette: string[], swatch: Swatch): number {
  if (swatch === 'black-white') {
    return palette.length > 0 && palette.every((hex) => !hueOf(hex)) ? 0 : -1
  }
  return palette.findIndex((hex) => hueOf(hex) === swatch)
}

export function colorSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0
  const shared = SWATCHES.filter(
    ({ name }) => swatchRank(a, name) >= 0 && swatchRank(b, name) >= 0
  ).length
  const isDark = ([first = '#000000']: string[]) => oklch(first).l < 0.5
  return shared + (isDark(a) === isDark(b) ? 1 : 0)
}
