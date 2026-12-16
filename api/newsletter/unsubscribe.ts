const SHOWCASE_API =
  process.env.SHOWCASE_API_URL || 'https://lenis-api.drkrm.workers.dev'

export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as {
    id?: unknown
  } | null
  const id = typeof body?.id === 'string' ? body.id.trim() : ''
  if (!id) return Response.json({ ok: false }, { status: 400 })
  await fetch(`${SHOWCASE_API}/newsletter/unsubscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  }).catch(() => {})
  return Response.json({ ok: true })
}
