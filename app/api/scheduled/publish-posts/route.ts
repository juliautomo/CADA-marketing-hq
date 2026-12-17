export const dynamic = 'force-dynamic'
export const maxDuration = 60
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://cada-marketing-hq.vercel.app'

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return NextResponse.json({ error: 'CRON_SECRET is not configured' }, { status: 500 })
  const authHeader = req.headers.get('authorization')
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Authorization header for internal API calls — bypasses the JWT session check in proxy.ts
  const internalAuth = { 'Authorization': `Bearer ${cronSecret}` }

  const { searchParams } = new URL(req.url)
  const force = searchParams.get('force') === 'true'
  const postId = searchParams.get('post_id')

  const supabase = createServiceClient()

  // Step 1: generate images for approved posts that are due
  const approvedQuery = supabase
    .from('cada_scheduled_posts')
    .select('*')
    .eq('status', 'approved')
    .lte('scheduled_at', new Date(Date.now() + 30 * 60 * 1000).toISOString()) // due within 30 min
    .order('scheduled_at', { ascending: true })
    .limit(2)

  const { data: approvedPosts } = await approvedQuery

  if (approvedPosts && approvedPosts.length > 0) {
    for (const post of approvedPosts) {
      const clientHeader: Record<string, string> = post.client_id ? { 'x-client-id': post.client_id } : {}
      try {
        const res = await fetch(`${APP_URL}/api/agents/post-queue/approve-and-generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...clientHeader, ...internalAuth },
          body: JSON.stringify({ id: post.id }),
          redirect: 'manual',
        })
        if (!res.ok) {
          const json = await res.json().catch(() => ({}))
          await supabase.from('cada_scheduled_posts')
            .update({ status: 'failed', error_message: json.error ?? `Image generation returned ${res.status}` })
            .eq('id', post.id)
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        await supabase.from('cada_scheduled_posts')
          .update({ status: 'failed', error_message: `Image generation request failed: ${msg}` })
          .eq('id', post.id)
      }
    }
  }

  // Step 2: Fetch pending posts — force mode ignores time check, post_id targets a single post
  let query = supabase.from('cada_scheduled_posts').select('*').eq('status', 'pending')
  if (postId) {
    query = query.eq('id', postId)
  } else if (!force) {
    query = query.lte('scheduled_at', new Date().toISOString())
  }
  const { data: posts, error } = await query.order('scheduled_at', { ascending: true })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!posts || posts.length === 0) return NextResponse.json({ published: 0 })

  const results: { id: string; platform: string; ok: boolean; error?: string }[] = []

  for (const post of posts) {
    try {
      const clientHeader: Record<string, string> = post.client_id ? { 'x-client-id': post.client_id } : {}
      let res: Response
      if (post.platform === 'instagram') {
        const mediaUrls = Array.isArray(post.media_urls) && post.media_urls.length > 1 ? post.media_urls : undefined
        res = await fetch(`${APP_URL}/api/instagram/post`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...clientHeader, ...internalAuth },
          redirect: 'manual',
          body: JSON.stringify({
            mediaUrl: post.media_url,
            mediaUrls,
            caption: post.caption,
            mediaType: post.media_type,
          }),
        })
      } else if (post.platform === 'tiktok') {
        res = await fetch(`${APP_URL}/api/tiktok/post`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...clientHeader, ...internalAuth },
          redirect: 'manual',
          body: JSON.stringify({
            videoUrl: post.media_url,
            caption: post.caption,
          }),
        })
      } else {
        continue
      }

      const json = await res.json()

      if (res.ok) {
        await supabase
          .from('cada_scheduled_posts')
          .update({ status: 'published', published_at: new Date().toISOString(), post_id: json.postId ?? json.post_id ?? null })
          .eq('id', post.id)
        results.push({ id: post.id, platform: post.platform, ok: true })
      } else {
        const msg = json.error ?? 'Unknown error'
        await supabase
          .from('cada_scheduled_posts')
          .update({ status: 'failed', error_message: msg })
          .eq('id', post.id)
        results.push({ id: post.id, platform: post.platform, ok: false, error: msg })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      await supabase
        .from('cada_scheduled_posts')
        .update({ status: 'failed', error_message: msg })
        .eq('id', post.id)
      results.push({ id: post.id, platform: post.platform, ok: false, error: msg })
    }
  }

  return NextResponse.json({ published: results.filter(r => r.ok).length, results })
}
