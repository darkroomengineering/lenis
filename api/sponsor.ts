export async function POST(request: Request): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null
  if (!body) {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  const type = typeof body.type === 'string' ? body.type.trim() : ''
  const company = typeof body.company === 'string' ? body.company.trim() : ''
  const message = typeof body.message === 'string' ? body.message.trim() : ''

  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !type) {
    return Response.json(
      { error: 'Contact name, valid email, and partnership type are required' },
      { status: 400 }
    )
  }

  const webhook = process.env.SLACK_WEBHOOK_URL
  if (webhook) {
    await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: `New Partnership Inquiry (${type}) from ${name}${company ? ` (${company})` : ''} <${email}>${message ? `\n${message}` : ''}`,
      }),
    }).catch(() => {})
  }

  return Response.json({ success: true })
}
