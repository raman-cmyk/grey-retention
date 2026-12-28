import { readPackEmailHtml } from '@/features/design-packs/html'

/** PACK-001: the safe HTML of one email in a design pack, for owners. */
export async function GET(request: Request) {
  return readPackEmailHtml(request)
}
