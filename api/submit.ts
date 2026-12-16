const SHOWCASE_API =
  process.env.SHOWCASE_API_URL || 'https://lenis-api.drkrm.workers.dev'

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null
  if (!body) {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  const url = typeof body.url === 'string' ? body.url.trim() : ''
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  const credits = Array.isArray(body.credits) ? body.credits : []
  const hasCredit = credits.some(
    (c) =>
      typeof c === 'object' &&
      c !== null &&
      typeof (c as { name?: unknown }).name === 'string' &&
      (c as { name: string }).name.trim().length > 0
  )

  if (
    !url ||
    !title ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !hasCredit
  ) {
    return Response.json(
      { error: 'Please fill in all required fields' },
      { status: 400 }
    )
  }

  const country = request.headers.get('x-vercel-ip-country') || undefined
  const upstream = await fetch(`${SHOWCASE_API}/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      title,
      email,
      credits,
      features: Array.isArray(body.features) ? body.features : [],
      technologies: Array.isArray(body.technologies) ? body.technologies : [],
      categories: Array.isArray(body.categories) ? body.categories : [],
      subscribe: Boolean(body.subscribe),
      country,
    }),
  })
  if (!upstream.ok) {
    const err = (await upstream.json().catch(() => ({}))) as { error?: string }
    return Response.json(
      { error: err.error || 'Submission failed' },
      { status: upstream.status }
    )
  }
  return Response.json({ success: true })
}
