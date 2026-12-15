import { NextResponse } from 'next/server'

export function proxy() {
  if (process.env.STUDY_ONLY !== 'true') return NextResponse.next()
  return new NextResponse('Use the study link assigned to you.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export const config = {
  matcher: ['/', '/baseline', '/api/audit', '/api/chat', '/api/config', '/api/generate', '/api/generations', '/api/submissions'],
}
