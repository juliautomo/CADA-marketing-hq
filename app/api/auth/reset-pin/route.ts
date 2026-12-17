import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { hashPin } from '@/lib/client-auth'
import { timingSafeEqual } from 'crypto'

export async function POST(req: NextRequest) {
  const { clientSlug, adminSecret, newPin } = await req.json()
  if (!clientSlug || !adminSecret || !newPin) {
    return NextResponse.json({ error: 'Missing fields' }, { status: 400 })
  }

  const expected = process.env.ADMIN_SECRET
  if (!expected) return NextResponse.json({ error: 'Admin reset not configured' }, { status: 503 })

  const a = Buffer.from(adminSecret.padEnd(64))
  const b = Buffer.from(expected.padEnd(64))
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: 'Invalid admin code' }, { status: 401 })
  }

  const db = createServiceClient()
  const { error } = await db
    .from('cada_clients')
    .update({ pin: hashPin(newPin) })
    .eq('slug', clientSlug.toLowerCase().trim())

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
