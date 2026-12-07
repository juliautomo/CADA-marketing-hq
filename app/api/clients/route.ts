export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { hashPin } from '@/lib/client-auth'
import { timingSafeEqual } from 'crypto'

export async function GET() {
  const db = createServiceClient()
  const { data } = await db
    .from('cada_clients')
    .select('name, slug, logo_url')
    .order('created_at', { ascending: true })
  return NextResponse.json({ clients: data ?? [] })
}

export async function POST(req: NextRequest) {
  const { name, slug, pin, logo_url, adminSecret } = await req.json()
  if (!name || !slug || !pin || !adminSecret) {
    return NextResponse.json({ error: 'name, slug, pin and adminSecret are required' }, { status: 400 })
  }

  const expected = process.env.ADMIN_SECRET
  if (!expected) return NextResponse.json({ error: 'Admin access not configured' }, { status: 503 })

  const a = Buffer.from(adminSecret.padEnd(64))
  const b = Buffer.from(expected.padEnd(64))
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: 'Invalid admin secret' }, { status: 401 })
  }

  const db = createServiceClient()
  const { data, error } = await db
    .from('cada_clients')
    .insert({ name, slug: slug.toLowerCase().trim(), pin: hashPin(pin), logo_url: logo_url ?? null })
    .select('id, name, slug, logo_url, created_at')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ client: data })
}
