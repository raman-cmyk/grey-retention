import { adminCrawl } from '@/features/email/block-library/crawl-http'
export const runtime = 'nodejs'
export const maxDuration = 240
export const GET = (request: Request) => adminCrawl(request, false)
export const POST = (request: Request) => adminCrawl(request, true)
