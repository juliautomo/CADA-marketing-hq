export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { hashPin, createSessionToken } from '@/lib/client-auth'

const MAX_ATTEMPTS = 5
const WINDOW_MINUTES = 15

export async function POST(req: NextRequest) {
  const { slug, pin } = await req.json()
  if (!slug || !pin) return NextResponse.json({ error: 'Missing fields' }, { status: 400 })

  const db = createServiceClient()

  // Look up client by slug — never expose the id in the request
  const { data: client } = await db
    .from('cada_clients')
    .select('id, name, slug, pin')
    .eq('slug', slug.toLowerCase().trim())
    .single()

  if (!client) return NextResponse.json({ error: 'Invalid username or password' }, { status: 401 })

  // Rate limit: max 5 failed attempts per client per 15 min
  const windowStart = new Date(Date.now() - WINDOW_MINUTES * 60 * 1000).toISOString()
  const { count } = await db
    .from('cada_login_attempts')
    .select('*', { count: 'exact', head: true })
    .eq('client_id', client.id)
    .eq('success', false)
    .gte('attempted_at', windowStart)

  if ((count ?? 0) >= MAX_ATTEMPTS) {
    return NextResponse.json({ error: 'Too many failed attempts. Try again in 15 minutes.' }, { status: 429 })
  }

  const success = client.pin === hashPin(pin)

  // Record attempt
  await db.from('cada_login_attempts').insert({
    client_id: client.id,
    success,
    ip: req.headers.get('x-forwarded-for') ?? null,
  })

  if (!success) {
    return NextResponse.json({ error: 'Invalid username or password' }, { status: 401 })
  }

  const token = await createSessionToken(client.id)
  const res = NextResponse.json({ ok: true, name: client.name })
  res.cookies.set('cada_client_id', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  })
  return res
}
