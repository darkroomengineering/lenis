export type Facet = 'categories' | 'technologies' | 'features'
export type Selection = Record<Facet, string[]>

export const FACETS: readonly Facet[] = [
  'categories',
  'technologies',
  'features',
]

export const FACET_LABELS: Record<Facet, string> = {
  categories: 'Categories',
  technologies: 'Technologies',
  features: 'Features',
}

export const TEMPLATE_FEATURE = 'Template'

export interface Credit {
  id: string
  name: string
  url: string | null
}

export interface ShowcaseEntry {
  id: string
  name: string
  slug: string
  url: string
  purchase: string | null
  thumbnail: string | null
  poster: string | null
  credits: Credit[]
  technologies: string[]
  features: string[]
  categories: string[]
  sponsorTechnologies: string[]
  sponsorFeatures: string[]
  sponsorCategories: string[]
  publishedAt: string
  sponsorHome: boolean
  sponsorShowcase: boolean
  sponsorTemplates: boolean
  palette: string[]
  created: string
  updated: string
}

export interface ShowcaseCardData {
  id: string
  title: string
  slug: string
  href: string
  purchase: string | null
  thumbnail: string | null
  poster: string | null
  thumbnailType: 'image' | 'video' | null
  credits: Credit[]
  technologies: string[]
  features: string[]
  categories: string[]
  sponsorTechnologies: string[]
  sponsorFeatures: string[]
  sponsorCategories: string[]
  publishedAt: string
  sponsored: boolean
  sponsorTemplates: boolean
  palette: string[]
}

export interface SubmitOptions {
  features: string[]
  technologies: string[]
  categories: string[]
}

export interface MajorSponsor {
  title: string
  url: string
  badge: string
}

export interface GitHubSponsor {
  login: string
  name: string | null
  avatarUrl: string
  url: string
}

export function emptySelection(): Selection {
  return { categories: [], technologies: [], features: [] }
}

export function getThumbnailType(url: string): 'image' | 'video' | null {
  const clean = url.split('?')[0] ?? ''
  const ext = (clean.split('.').pop() ?? '').toLowerCase()
  if (['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'svg'].includes(ext)) {
    return 'image'
  }
  if (['mp4', 'webm', 'mov'].includes(ext)) {
    return 'video'
  }
  return null
}

export function toUtmHref(raw: string): string {
  if (!raw) return '#'
  if (raw.includes('?aff=')) return raw
  const base = raw.startsWith('http') ? raw : `https://${raw}`
  const sep = base.includes('?') ? '&' : '?'
  return `${base}${sep}utm_source=lenis`
}

export function stackSponsors<T>(
  list: T[],
  endIndex: number,
  sponsors: T[]
): void {
  if (sponsors.length === 0) return
  const start = Math.max(0, endIndex - sponsors.length + 1)
  list.splice(start, 0, ...[...sponsors].reverse())
}

export function mulberry32(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function toShowcaseCard(entry: ShowcaseEntry): ShowcaseCardData {
  return {
    id: entry.id,
    title: entry.name,
    slug: entry.slug ?? '',
    href: toUtmHref(entry.url ?? ''),
    purchase: entry.purchase ? toUtmHref(entry.purchase) : null,
    thumbnail: entry.thumbnail,
    poster: entry.poster,
    thumbnailType: getThumbnailType(entry.thumbnail ?? ''),
    credits: entry.credits ?? [],
    technologies: entry.technologies ?? [],
    features: entry.features ?? [],
    categories: entry.categories ?? [],
    sponsorTechnologies: entry.sponsorTechnologies ?? [],
    sponsorFeatures: entry.sponsorFeatures ?? [],
    sponsorCategories: entry.sponsorCategories ?? [],
    publishedAt: entry.publishedAt || entry.created || '',
    sponsored: Boolean(entry.sponsorShowcase),
    sponsorTemplates: Boolean(entry.sponsorTemplates),
    palette: entry.palette ?? [],
  }
}

export function matchesSearch(
  item: Pick<ShowcaseCardData, 'title' | 'credits'>,
  search: string
): boolean {
  if (!search) return true
  const q = search.toLowerCase()
  return (
    item.title.toLowerCase().includes(q) ||
    item.credits.some((c) => c.name.toLowerCase().includes(q))
  )
}

export function matchesFacet(
  item: Record<Facet, string[]>,
  facet: Facet,
  selected: string[]
): boolean {
  if (selected.length === 0) return true
  return selected.some((v) => item[facet].includes(v))
}

export function buildFacetOptions(corpus: ShowcaseCardData[]): Selection {
  const totals: Record<Facet, Record<string, number>> = {
    categories: {},
    technologies: {},
    features: {},
  }
  for (const item of corpus) {
    for (const facet of FACETS) {
      for (const value of item[facet]) {
        totals[facet][value] = (totals[facet][value] ?? 0) + 1
      }
    }
  }
  const options = emptySelection()
  for (const facet of FACETS) {
    options[facet] = Object.keys(totals[facet]).sort(
      (a, b) => (totals[facet][b] ?? 0) - (totals[facet][a] ?? 0)
    )
  }
  options.features = options.features.filter((o) => o !== TEMPLATE_FEATURE)
  return options
}

export function computeFacetCounts(
  corpus: ShowcaseCardData[],
  selection: Selection,
  search: string
): Record<Facet, Record<string, number>> {
  const counts: Record<Facet, Record<string, number>> = {
    categories: {},
    technologies: {},
    features: {},
  }
  for (const facet of FACETS) {
    const others = FACETS.filter((f) => f !== facet)
    for (const item of corpus) {
      if (!matchesSearch(item, search)) continue
      if (!others.every((f) => matchesFacet(item, f, selection[f]))) continue
      for (const value of item[facet]) {
        counts[facet][value] = (counts[facet][value] ?? 0) + 1
      }
    }
  }
  return counts
}

const FEATURED_HOME_NAMES = [
  'Careers at Netflix',
  'Editions Spring ’26',
  'Lando Norris',
  'Grand Theft Auto VI',
  'Google Cloud x Team USA',
  'Eat Real Food',
  'Ibicash',
]

const normalizeName = (s: string) =>
  s
    .replace(/[\u2018\u2019]/g, "'")
    .trim()
    .toLowerCase()

export function pickHomeShowcase(entries: ShowcaseEntry[]): ShowcaseCardData[] {
  const byNorm = new Map<string, ShowcaseEntry>()
  for (const e of entries) {
    byNorm.set(normalizeName(e.name), e)
  }
  const featured: ShowcaseCardData[] = []
  for (const name of FEATURED_HOME_NAMES) {
    const found = byNorm.get(normalizeName(name))
    if (found) featured.push(toShowcaseCard(found))
  }
  if (featured.length < 7) {
    const seen = new Set(featured.map((c) => c.id))
    for (const e of entries) {
      if (featured.length >= 7) break
      if (!seen.has(e.id) && !e.features.includes(TEMPLATE_FEATURE)) {
        seen.add(e.id)
        featured.push(toShowcaseCard(e))
      }
    }
  }
  const seenSponsored = new Set<string>()
  const sponsored: ShowcaseCardData[] = []
  for (const e of entries) {
    if (e.sponsorHome && !seenSponsored.has(e.id)) {
      seenSponsored.add(e.id)
      sponsored.push({ ...toShowcaseCard(e), sponsored: true })
    }
  }
  // Interleave 2 featured : 1 sponsored
  const out: ShowcaseCardData[] = []
  let fi = 0
  let si = 0
  while (fi < featured.length || si < sponsored.length) {
    for (let k = 0; k < 2 && fi < featured.length; k++) {
      const item = featured[fi++]
      if (item) out.push(item)
    }
    if (si < sponsored.length) {
      const item = sponsored[si++]
      if (item) out.push(item)
    }
  }
  return out
}

export function formatMetricCount(n: number): string {
  if (n >= 1_000_000) {
    const val = Math.floor((n / 1_000_000) * 10) / 10
    return `${val.toFixed(1).replace(/\.0$/, '')}M+`
  }
  if (n >= 1_000) {
    const val = Math.floor((n / 1_000) * 10) / 10
    return `${val.toFixed(1).replace(/\.0$/, '')}K+`
  }
  return `${n}+`
}
