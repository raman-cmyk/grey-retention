import { adminCrawl } from '@/features/email/block-library/crawl-http'

export const runtime = 'nodejs'
export const maxDuration = 240

const isEmailLibrary = (request: Request) =>
  new URL(request.url).searchParams.get('feature') === 'email-library'

export async function GET(request: Request) {
  if (isEmailLibrary(request)) {
    const { readCatalogSource } =
      await import('@/features/admin-email-catalog/source')
    return readCatalogSource(request)
  }
  return adminCrawl(request, false)
}

export async function POST(request: Request) {
  if (isEmailLibrary(request)) {
    const { submitCatalog } =
      await import('@/features/admin-email-catalog/http')
    return submitCatalog(request)
  }
  return adminCrawl(request, true)
}
