import { Suspense } from 'react'
import { LoadingPage } from '@/components/gros/nav'
import { BehindWindow, ListBoundary } from '@/features/popups/behind-window'
import { PopupsList } from '@/features/popups/popups-list'

/**
 * POP-BACK-001: the Popups page is drawn here, so it stays on screen,
 * dimmed, while a popup window (pick, edit, check, tests) is open on it.
 * Next keeps a layout between its pages: closing a window shows the page
 * as it was left, and a window's own address shows the page behind too.
 */
export default function PopupsLayout({
  children
}: {
  children: React.ReactNode
}) {
  return (
    <>
      <BehindWindow>
        <ListBoundary>
          <Suspense
            fallback={
              <LoadingPage
                current="popups"
                title="Popups"
                words="Opening Popups"
              />
            }
          >
            <PopupsList />
          </Suspense>
        </ListBoundary>
      </BehindWindow>
      {children}
    </>
  )
}
