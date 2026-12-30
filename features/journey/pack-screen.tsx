'use client'

import { Lock } from 'lucide-react'
import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { EmailThumb } from '@/features/admin-email-catalog/email-picture'
import { PackGallery } from '@/features/design-packs/gallery'
import { emailCount, type DesignPack } from '@/features/design-packs/model'
import { chooseDesignPack, chooseDesigns } from './actions'
import styles from './journey.module.css'
import { packs, type Pack } from './packs'

const order = { first: 0, afterName: 1, last: 3, none: 1 } as const
const items = (pack: Pack) =>
  pack.look.align === 'center' ? 'center' : 'flex-start'

/**
 * FLOW-105, PACK-002: one look for every email in every flow. The page opens
 * on the store's own pack with all its emails; the list beside them shows
 * another pack, and Use this pack changes to it. The choice is GROS's own
 * setting and changes nothing in Klaviyo.
 */
export function PackScreen({
  chosen,
  designs = [],
  mine: own = null,
  start = null,
  failed,
  owner,
  store
}: {
  chosen: Pack | null
  /** PACK-001: the packs of real emails the GROS admin shows to stores. */
  designs?: DesignPack[]
  /** The one of them this store chose, also when it is hidden since. */
  mine?: DesignPack | null
  /** The pack an old link asks for. */
  start?: string | null
  failed: boolean
  owner: boolean
  store: string
}) {
  const real =
    own && !designs.some((d) => d.id === own.id) ? [own, ...designs] : designs
  const keys = [...real.map((d) => d.id), ...packs.map((p) => p.key)]
  const mine = own?.id ?? chosen?.key ?? null
  const [picked, setPicked] = useState(start)
  const at = [picked, mine].find((key) => key && keys.includes(key)) ?? keys[0]
  const designPack = real.find((d) => d.id === at)
  const style = packs.find((p) => p.key === at)
  const top = useRef<HTMLDivElement>(null)
  const show = (key: string) => {
    setPicked(key)
    // Far down a long pack, the next one starts from its first email.
    if ((top.current?.getBoundingClientRect().top ?? 0) < 0)
      top.current?.scrollIntoView?.()
  }
  const name = designPack?.name ?? style?.name ?? ''
  return (
    <div ref={top} className={styles.packPage}>
      <div role="group" aria-label="Design packs" className={styles.packList}>
        {real.map((pack) => (
          <PackOption
            key={pack.id}
            name={pack.name}
            about={emailCount(pack.emails.length)}
            mine={pack.id === mine}
            open={pack.id === at}
            show={() => show(pack.id)}
          >
            {pack.emails[0] ? <EmailThumb card={pack.emails[0]} eager /> : null}
          </PackOption>
        ))}
        {real.length ? (
          <p className="type-caption px-[var(--space-3)] pt-[var(--space-4)] text-[var(--stone)]">
            Simple styles
          </p>
        ) : null}
        {packs.map((pack) => (
          <PackOption
            key={pack.key}
            name={pack.name}
            about={pack.likes[0]}
            mine={pack.key === mine}
            open={pack.key === at}
            show={() => show(pack.key)}
          >
            <Swatch pack={pack} />
          </PackOption>
        ))}
      </div>
      <div className="flex min-w-0 flex-col gap-[var(--space-5)]">
        {failed ? (
          <p role="alert" className="type-body">
            GROS could not read your choice just now. Reload the page.
          </p>
        ) : mine ? null : (
          <p className="type-body text-[var(--stone)]">
            {owner
              ? 'Choose the one that feels like your brand. Your own colors, logo and photos go in it'
              : 'The workspace owner chooses one'}
          </p>
        )}
        <ActionAnswers first>
          <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
            <div className="min-w-0">
              <h2 className="type-title break-words">{name}</h2>
              <p className="type-caption mt-0.5 break-words text-[var(--stone)]">
                {designPack
                  ? [emailCount(designPack.emails.length), designPack.note]
                      .filter(Boolean)
                      .join(' · ')
                  : style?.likes.join(', ')}
              </p>
            </div>
            {at === mine ? (
              <p className="type-body-strong flex h-[var(--control-sm)] shrink-0 items-center gap-[var(--space-2)]">
                <Lock aria-hidden size={18} strokeWidth={2.2} />
                Your pack
              </p>
            ) : owner && !failed && at ? (
              <ActionButton
                key={at}
                action={designPack ? chooseDesigns : chooseDesignPack}
                label="Use this pack"
                spokenLabel={name}
                size="row"
                fields={{ pack: at }}
              />
            ) : null}
          </div>
          {designPack?.emails.length ? (
            <PackGallery
              key={designPack.id}
              emails={designPack.emails}
              owner={owner}
            />
          ) : designPack ? (
            <p className="type-body">
              This pack has no emails right now. Choose another one.
            </p>
          ) : style ? (
            <Sample pack={style} store={store} />
          ) : null}
        </ActionAnswers>
      </div>
    </div>
  )
}

/** One pack in the list: a click shows it, and changes nothing yet. */
function PackOption({
  name,
  about,
  mine,
  open,
  show,
  children
}: {
  name: string
  about: string
  mine: boolean
  open: boolean
  show: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={open}
      onClick={show}
      className={styles.packOption}
    >
      <span aria-hidden className={styles.packThumb}>
        {children}
      </span>
      <span className="min-w-0">
        <span className="type-body-strong block break-words">{name}</span>
        <span className="type-caption block text-[var(--stone)]">
          {mine ? 'Your pack' : about}
        </span>
      </span>
    </button>
  )
}

/** A simple style, small: its ground, words and button. */
const Swatch = ({ pack: { look } }: { pack: Pack }) => (
  <span className={styles.swatch} style={{ background: look.ground }}>
    <span style={{ background: look.ink }} />
    <span
      style={{ background: look.button, borderRadius: look.buttonRadius }}
    />
  </span>
)

/** One email and two small ones in this look: made-up words, no real email. */
function Sample({ pack, store }: { pack: Pack; store: string }) {
  const { look, sample } = pack
  const [size, line, weight] = look.headline
  const font = look.serif ? 'Georgia, serif' : undefined
  const sheet: CSSProperties = {
    background: look.ground,
    color: look.ink,
    alignItems: items(pack),
    textAlign: look.align
  }
  const photo = (tint: string): CSSProperties => ({
    order: order[look.photo],
    display: look.photo === 'none' ? 'none' : 'flex',
    borderRadius: look.photoRadius,
    background: tint
  })
  const button: CSSProperties = {
    borderRadius: look.buttonRadius,
    background: look.button,
    color: look.buttonInk
  }
  return (
    <div aria-hidden className={styles.sample}>
      <div className={styles.sheet} style={{ ...sheet, fontFamily: font }}>
        <span className="type-caption max-w-full truncate font-semibold">
          {store}
        </span>
        <span className={styles.photo} style={photo(look.tint)}>
          <span
            className="h-[38px] w-[84px] rounded-[6px]"
            style={{ background: look.shape }}
          />
        </span>
        <span
          className="order-2"
          style={{
            fontSize: size,
            lineHeight: `${line}px`,
            fontWeight: weight
          }}
        >
          {sample.title}
        </span>
        <span className="type-caption order-2">{sample.body}</span>
        <span
          className="type-caption order-2 px-4 py-[9px] font-semibold"
          style={button}
        >
          Shop now
        </span>
      </div>
      <div className={styles.minis}>
        {[look.tint, look.otherTint].map((tint, i) => (
          <div key={i} className={styles.mini} style={sheet}>
            <Bar width={34} ink={look.ink} first />
            <span className={styles.photo} style={photo(tint)} />
            <Bar width="80%" ink={look.ink} />
            <Bar width="55%" ink={look.ink} />
            <span className="order-2 h-4 w-12 shrink-0" style={button} />
          </div>
        ))}
      </div>
    </div>
  )
}
const Bar = ({
  width,
  ink,
  first = false
}: {
  width: number | string
  ink: string
  first?: boolean
}) => (
  <span
    className="h-1.5 shrink-0 rounded-[var(--radius-pill)]"
    style={{ width, background: ink, order: first ? 0 : 2 }}
  />
)
