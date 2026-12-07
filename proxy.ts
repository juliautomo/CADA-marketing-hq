import { NextRequest, NextResponse } from 'next/server'
import { jwtVerify } from 'jose'

const PUBLIC_PATHS = ['/login', '/api/auth/client-login', '/api/auth/reset-pin', '/api/auth/logout', '/api/clients']

function getSessionSecret(): Uint8Array {
  const secret = process.env.SESSION_SECRET
  if (!secret) throw new Error('SESSION_SECRET env var is not set')
  return new TextEncoder().encode(secret)
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl

  // Allow public paths and static assets
  if (
    PUBLIC_PATHS.some(p => pathname.startsWith(p)) ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon')
  ) {
    return NextResponse.next()
  }

  // Allow cron requests authenticated via CRON_SECRET
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret && pathname.startsWith('/api/scheduled/')) {
    const auth = req.headers.get('authorization')
    if (auth === `Bearer ${cronSecret}`) {
      return NextResponse.next()
    }
  }

  const token = req.cookies.get('cada_client_id')?.value
  if (!token) {
    const loginUrl = new URL('/login', req.url)
    loginUrl.searchParams.set('next', pathname)
    return NextResponse.redirect(loginUrl)
  }

  // Verify JWT signature — reject forged cookies
  let clientId: string
  try {
    const { payload } = await jwtVerify(token, getSessionSecret())
    clientId = (payload.sub as string | undefined) ?? ''
    if (!clientId) throw new Error('missing sub')
  } catch {
    const loginUrl = new URL('/login', req.url)
    loginUrl.searchParams.set('next', pathname)
    const res = NextResponse.redirect(loginUrl)
    res.cookies.delete('cada_client_id')
    return res
  }

  // Inject verified client_id into request headers so API routes can read it
  const requestHeaders = new Headers(req.headers)
  requestHeaders.set('x-client-id', clientId)
  return NextResponse.next({ request: { headers: requestHeaders } })
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
