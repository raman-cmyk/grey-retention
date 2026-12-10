'use client'

import { useState } from 'react'
import { Check, Eye, Send } from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import { FollowForm } from '@/features/competitors/inspiration/follow-form'
import { buttonClasses } from '@/components/gros/button'
import { useHomePrompt } from './prompt-context'
import { CampaignTransformation } from './campaign-transformation'
import { RefreshHome } from './refresh'
import {
  automationBrief,
  type AutomationBrand,
  type AutomationMode
} from './dashboard-model'

/** Mode choices prepare configuration; this UI never activates provider sends. */
export function BrandSetup({
  brands,
  owner
}: {
  brands: AutomationBrand[] | null
  owner: boolean
}) {
  const prompt = useHomePrompt()
  const [open, setOpen] = useState(false)
  const [brandId, setBrandId] = useState('')
  const [mode, setMode] = useState<AutomationMode>('review')
  const [search, setSearch] = useState('')
  const [prepared, setPrepared] = useState(false)
  const brand = brands?.find((b) => b.id === brandId)
  const close = () => setOpen(false)
  return (
    <>
      <section
        aria-label="Campaign automation"
        className="grid overflow-hidden rounded-[24px] bg-[var(--lime)] lg:grid-cols-[1fr_1.08fr]"
      >
        <div className="flex flex-col items-start justify-center px-7 py-10 sm:px-11 sm:py-14">
          <h2 className="max-w-[530px] text-[clamp(40px,4.7vw,68px)] leading-[1.02] font-medium text-[var(--forest)]">
            Let GROS run
            <br />
            your campaigns
          </h2>
          <p className="mt-6 max-w-[410px] text-base leading-7 text-[var(--forest)]">
            Pick a brand. GROS learns what they send, reverse-engineers the
            strategy, and designs campaigns for yours.
          </p>
          <p className="mt-3 max-w-[410px] text-base leading-7 text-[var(--forest)]">
            Review them first, or let GROS send.
          </p>
          {owner ? (
            <button
              type="button"
              className={`${buttonClasses('main')} mt-8`}
              onClick={() => {
                setOpen(true)
                setPrepared(false)
              }}
            >
              Put GROS to work
            </button>
          ) : (
            <p className="mt-6 text-sm text-[var(--forest)]">
              Your workspace owner can set up campaign automation.
            </p>
          )}
        </div>
        <div className="flex items-center bg-[var(--forest)] px-2 py-6 sm:px-5">
          <CampaignTransformation />
        </div>
      </section>
      <Modal
        open={open}
        onClose={close}
        title={
          brand
            ? 'Review first or auto-send?'
            : 'Which brand should GROS learn from?'
        }
        subtitle={
          brand
            ? `GROS uses ${brand.name} as the reference and handles the strategy, copy and design.`
            : undefined
        }
        footer={
          brand ? (
            <button
              type="button"
              className={buttonClasses('main', 'row')}
              disabled={
                !owner || !prompt || !brand.emails.length || brand.unavailable
              }
              onClick={() => {
                const brief = automationBrief(brand, mode)
                setPrepared(true)
                close()
                // Let the dialog restore focus before the composer takes it.
                requestAnimationFrame(() => prompt?.choose(brief))
              }}
            >
              Prepare setup
            </button>
          ) : undefined
        }
      >
        {brand ? (
          <>
            <p className="mb-5 text-sm leading-6 text-[var(--stone)]">
              This prepares a setup brief in Ask GROS. Sending stays off until
              automation is available and separately activated.
            </p>
            <div className="mb-6 flex items-center justify-between gap-4">
              <div>
                <p className="text-base font-semibold">{brand.name}</p>
                <p className="mt-1 text-sm text-[var(--stone)]">
                  {brand.domain}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBrandId('')
                  setPrepared(false)
                }}
                className="min-h-11 text-sm font-semibold text-[var(--forest)]"
              >
                Change brand
              </button>
            </div>
            {brand.emails.length ? null : (
              <p
                role="status"
                className="mb-5 text-sm leading-6 text-[var(--stone)]"
              >
                {brand.unavailable
                  ? 'This brand’s emails couldn’t be loaded. Try again to check its references.'
                  : 'We’re waiting for this brand’s emails. Setup can continue once campaigns arrive.'}
                <span className="block">
                  <RefreshHome />
                </span>
              </p>
            )}
            <fieldset>
              <legend className="sr-only">Campaign sending preference</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  {
                    value: 'review' as const,
                    title: 'Review first',
                    text: 'GROS creates. You approve each campaign before it sends.',
                    icon: Eye
                  },
                  {
                    value: 'auto' as const,
                    title: 'Auto-send',
                    text: 'Prepare automatic sending using your brand and campaign rules.',
                    icon: Send
                  }
                ].map(({ value, title, text, icon: Icon }) => (
                  <label
                    key={value}
                    className={`relative cursor-pointer rounded-2xl border-2 p-5 ${mode === value ? 'border-[var(--forest)] bg-[var(--lime-soft)]' : 'border-[var(--line)] bg-white'}`}
                  >
                    <input
                      type="radio"
                      name="sending-mode"
                      value={value}
                      checked={mode === value}
                      onChange={() => setMode(value)}
                      className="peer sr-only"
                    />
                    <span className="absolute inset-0 rounded-2xl peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-[var(--forest)]" />
                    <div className="mb-5 flex items-center justify-between">
                      <Icon size={24} aria-hidden="true" />
                      <span
                        className={`flex size-5 items-center justify-center rounded-full ${mode === value ? 'bg-[var(--forest)] text-white' : 'border border-[var(--stone)]'}`}
                      >
                        {mode === value ? (
                          <Check size={13} aria-hidden="true" />
                        ) : null}
                      </span>
                    </div>
                    <span className="block text-lg font-semibold">{title}</span>
                    <span className="mt-2 block text-sm leading-6 text-[var(--stone)]">
                      {text}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        ) : (
          <>
            {brands === null ? (
              <p role="status" className="mb-5 text-sm">
                Your followed brands couldn’t be loaded.
                <span className="block">
                  <RefreshHome />
                </span>
              </p>
            ) : brands.length ? (
              <>
                <label className="sr-only" htmlFor="brand-search">
                  Find a followed brand
                </label>
                <input
                  id="brand-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Find a followed brand"
                  className="mb-3 w-full rounded-xl border border-[var(--line)] px-4 py-3 text-base"
                />
                <ul className="mb-5 max-h-72 overflow-y-auto">
                  {brands
                    .filter((b) =>
                      `${b.name} ${b.domain}`
                        .toLowerCase()
                        .includes(search.trim().toLowerCase())
                    )
                    .map((b) => (
                      <li key={b.id}>
                        <button
                          type="button"
                          onClick={() => setBrandId(b.id)}
                          className="flex w-full items-center gap-4 rounded-xl px-3 py-4 text-left hover:bg-[var(--lime-soft)]"
                        >
                          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[var(--lime-soft)] text-xl font-semibold text-[var(--forest)]">
                            {b.name.slice(0, 1).toUpperCase()}
                          </span>
                          <span>
                            <span className="block text-base font-semibold">
                              {b.name}
                            </span>
                            <span className="mt-1 block text-sm text-[var(--stone)]">
                              {b.domain}
                              {b.unavailable
                                ? ' · Unavailable'
                                : !b.emails.length
                                  ? ' · Waiting for emails'
                                  : ''}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  {!brands.some((b) =>
                    `${b.name} ${b.domain}`
                      .toLowerCase()
                      .includes(search.trim().toLowerCase())
                  ) ? (
                    <li className="py-3 text-sm text-[var(--stone)]">
                      No matching followed brands.
                    </li>
                  ) : null}
                </ul>
              </>
            ) : (
              <p className="mb-5 text-base leading-7 text-[var(--stone)]">
                Add the brand you want GROS to learn from.
              </p>
            )}
            {owner ? (
              <details open={brands?.length === 0}>
                <summary className="mb-4 cursor-pointer text-sm font-semibold">
                  Follow a new brand
                </summary>
                <FollowForm compact />
              </details>
            ) : null}
          </>
        )}
      </Modal>
      <p role="status" className="sr-only">
        {prepared ? 'Sending has not been activated.' : ''}
      </p>
    </>
  )
}
