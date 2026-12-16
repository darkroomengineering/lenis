const SHOWCASE_API =
  process.env.SHOWCASE_API_URL || 'https://lenis-api.drkrm.workers.dev'

export async function POST(request: Request): Promise<Response> {
  const country = request.headers.get('x-vercel-ip-country') || ''
  if (!/^[A-Z]{2}$/.test(country)) return new Response(null, { status: 204 })
  const body = (await request.json().catch(() => null)) as {
    id?: unknown
  } | null
  const id = typeof body?.id === 'string' ? body.id : ''
  if (!/^[a-z0-9]{15}$/.test(id)) return new Response(null, { status: 204 })
  await fetch(`${SHOWCASE_API}/newsletter/country`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, country }),
  }).catch(() => {})
  return new Response(null, { status: 204 })
}
