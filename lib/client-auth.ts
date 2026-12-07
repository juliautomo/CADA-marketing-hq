import { cookies } from 'next/headers'
import { createHash } from 'crypto'
import { SignJWT, jwtVerify } from 'jose'

const COOKIE_NAME = 'cada_client_id'
const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge: 60 * 60 * 24 * 30, // 30 days
}

function getSessionSecret(): Uint8Array {
  const secret = process.env.SESSION_SECRET
  if (!secret) throw new Error('SESSION_SECRET env var is not set')
  return new TextEncoder().encode(secret)
}

export function hashPin(pin: string): string {
  const secret = process.env.PIN_SECRET
  if (!secret) throw new Error('PIN_SECRET env var is not set')
  return createHash('sha256').update(pin + secret).digest('hex')
}

export async function createSessionToken(clientId: string): Promise<string> {
  return new SignJWT({ sub: clientId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30d')
    .sign(getSessionSecret())
}

export async function verifySessionToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getSessionSecret())
    return (payload.sub as string) ?? null
  } catch {
    return null
  }
}

export async function getClientId(): Promise<string | null> {
  const store = await cookies()
  const token = store.get(COOKIE_NAME)?.value
  if (!token) return null
  return verifySessionToken(token)
}

export async function setClientCookie(clientId: string) {
  const token = await createSessionToken(clientId)
  const store = await cookies()
  store.set(COOKIE_NAME, token, COOKIE_OPTS)
}

export async function clearClientCookie() {
  const store = await cookies()
  store.delete(COOKIE_NAME)
}
