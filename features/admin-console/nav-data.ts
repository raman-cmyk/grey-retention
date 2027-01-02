import 'server-only'
import type { AdminNavData } from '@/components/gros/admin-nav-live'
import { readWebsiteMessages } from '@/features/new-clients/store'
import { logger } from '@/lib/logger'
import { readOpenTickets, readStores } from './data'

const orNull = <T>(read: Promise<T>) =>
  read.catch((): null => {
    logger.error('An admin menu read failed')
    return null
  })

/**
 * ADM-MENU-001: the sidebar's counts and stores. It never rejects: the menu
 * must open when a read fails, and then shows no count.
 */
export async function readAdminNav(): Promise<AdminNavData> {
  const [support, website, stores] = await Promise.all([
    orNull(readOpenTickets()),
    orNull(readWebsiteMessages()),
    orNull(readStores())
  ])
  return {
    support,
    'new-clients': website?.open ?? null,
    stores: stores?.map(({ id, name }) => ({ id, name })) ?? null
  }
}
