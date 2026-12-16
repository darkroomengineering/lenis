const SHOWCASE_API =
  process.env.SHOWCASE_API_URL || 'https://lenis-api.drkrm.workers.dev'

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    email?: unknown
  } | null
  const email = typeof body?.email === 'string' ? body.email.trim() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json(
      { error: 'Please enter a valid email' },
      { status: 400 }
    )
  }
  const country = request.headers.get('x-vercel-ip-country') || undefined
  const upstream = await fetch(`${SHOWCASE_API}/newsletter/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, country }),
  })
  if (!upstream.ok) {
    const err = (await upstream.json().catch(() => ({}))) as { error?: string }
    return Response.json(
      { error: err.error || 'Subscription failed' },
      { status: upstream.status }
    )
  }
  return Response.json({ success: true })
}
