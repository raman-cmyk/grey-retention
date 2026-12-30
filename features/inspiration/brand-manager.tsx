'use client'

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { Plus, Users, X } from 'lucide-react'
import { Button } from '@/components/gros/button'
import { BrandLogo } from './brand-logo'

type Brand = { name: string; domain: string; logo: string | null }
const BrandManagerContext = createContext<{
  brands: Brand[]
  unavailable: boolean
  count: string
  show: () => void
} | null>(null)

/** A compact visual entry point; the existing server actions stay in its body. */
export function BrandManager({
  brands,
  limit,
  unavailable,
  children,
  management,
  initiallyOpen = false
}: {
  brands: Brand[]
  limit: number
  unavailable: boolean
  children: ReactNode
  management: ReactNode
  initiallyOpen?: boolean
}) {
  const [open, setOpen] = useState(initiallyOpen)
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const countId = useId()
  const count = unavailable
    ? 'Temporarily unavailable'
    : `${brands.length} of ${limit} followed`

  useEffect(() => {
    const el = dialog.current
    if (!el) return
    if (open && !el.open) el.showModal()
    else if (!open && el.open) el.close()
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [open])

  return (
    <BrandManagerContext
      value={{ brands, unavailable, count, show: () => setOpen(true) }}
    >
      {children}
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        aria-describedby={countId}
        onCancel={(event) => {
          event.preventDefault()
          setOpen(false)
        }}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest('a[href]')
          ) {
            setOpen(false)
          }
          if (event.target !== event.currentTarget) return
          const box = event.currentTarget.getBoundingClientRect()
          if (
            event.clientX < box.left ||
            event.clientX > box.right ||
            event.clientY < box.top ||
            event.clientY > box.bottom
          ) {
            setOpen(false)
          }
        }}
        className="m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-[56rem] flex-col overflow-hidden rounded-[var(--radius-md)] border-0 bg-[var(--white)] p-0 text-[var(--ink)] shadow-xl backdrop:bg-black/40 open:flex"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 px-6 pt-6 pb-5">
          <div>
            <h2 id={titleId} className="type-heading">
              Manage brands
            </h2>
            <p id={countId} className="type-caption mt-1 text-[var(--stone)]">
              {count}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close brand manager"
            onClick={() => setOpen(false)}
            className="-mt-2 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-[var(--stone)] hover:bg-[var(--mist)] focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <X size={21} aria-hidden />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto px-6 pb-6">{management}</div>
      </dialog>
    </BrandManagerContext>
  )
}

/** The visual control lives in the toolbar; the modal sits outside the email region. */
export function BrandManagerTrigger() {
  const manager = useContext(BrandManagerContext)
  if (!manager) return null
  const { brands, unavailable, count, show } = manager
  return (
    <button
      type="button"
      aria-label={`Manage brands, ${count}`}
      aria-haspopup="dialog"
      onClick={show}
      className="ml-auto flex min-h-11 items-center gap-3 rounded-[var(--radius-sm)] px-1 text-left text-[var(--ink)] hover:text-[var(--forest)] focus-visible:outline-2 focus-visible:outline-offset-4"
    >
      <span aria-hidden className="flex items-center -space-x-2">
        {brands.length ? (
          brands.slice(0, 3).map((brand) => (
            <span
              key={brand.domain}
              className="rounded-full ring-2 ring-[var(--white)]"
            >
              <BrandLogo {...brand} size="sm" />
            </span>
          ))
        ) : (
          <span className="flex size-9 items-center justify-center rounded-full bg-[var(--mist)]">
            <Users size={18} />
          </span>
        )}
        <span className="flex size-9 items-center justify-center rounded-full bg-[var(--lime)] text-[var(--forest)] ring-2 ring-[var(--white)]">
          <Plus size={17} />
        </span>
      </span>
      <span>
        <span className="type-body-strong block">Manage brands</span>
        {unavailable ? (
          <span className="type-caption block text-[var(--stone)]">
            Unavailable
          </span>
        ) : null}
      </span>
    </button>
  )
}

/** For a store with no competitors yet: opens Manage brands on the page. */
export function AddCompetitorButton() {
  const manager = useContext(BrandManagerContext)
  if (!manager) return null
  return (
    <Button
      label="Add a competitor"
      size="row"
      aria-haspopup="dialog"
      onClick={manager.show}
    />
  )
}
