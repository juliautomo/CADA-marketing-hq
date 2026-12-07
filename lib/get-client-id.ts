import { NextRequest } from 'next/server'
import { verifySessionToken } from '@/lib/client-auth'
import { cookies } from 'next/headers'

// Use in API route handlers — reads from request headers (set by proxy after JWT verification)
export function getClientIdFromRequest(req: NextRequest): string | null {
  return req.headers.get('x-client-id') ?? null
}

// Use in Server Components / server actions — verifies the JWT cookie
export async function getClientIdFromCookies(): Promise<string | null> {
  const store = await cookies()
  const token = store.get('cada_client_id')?.value
  if (!token) return null
  return verifySessionToken(token)
}
