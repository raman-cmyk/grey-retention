import type { CSSProperties } from 'react'
import { Lock } from 'lucide-react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { cn } from '@/lib/utils'
import { chooseDesignPack } from './actions'
import styles from './journey.module.css'
import { packs, type Pack } from './packs'
import { journeyHref } from './parts'

const order = { first: 0, afterName: 1, last: 3, none: 1 } as const
const items = (pack: Pack) =>
  pack.look.align === 'center' ? 'center' : 'flex-start'

/**
 * FLOW-105: one look for every email in every flow. The owner picks from
 * samples; the choice is GROS's own setting and changes nothing in Klaviyo.
 */
export function PackScreen({
  chosen,
  failed,
  owner,
  store,
  buildOn
}: {
  chosen: Pack | null
  failed: boolean
  owner: boolean
  store: string
  /** GROS's own switch for building flows. */
  buildOn: boolean
}) {
  return (
    <>
      {chosen ? (
        <section
          aria-label="Your design pack"
          className="flex flex-wrap items-center justify-between gap-[var(--space-5)] rounded-[var(--radius-lg)] bg-[var(--lime)] px-[var(--space-8)] py-[var(--space-7)] text-[var(--ink)]"
        >
          <div>
            <h1 className="type-title">Your style is {chosen.name}</h1>
            <div className="mt-[var(--space-4)] flex flex-wrap items-center gap-[var(--space-2)]">
              <p className="type-body mr-1.5">
                Flows you build from now on get
              </p>
              {chosen.likes.map((like) => (
                <span
                  key={like}
                  className="type-body-strong inline-flex h-10 items-center rounded-[var(--radius-pill)] bg-[var(--lime-soft)] px-[var(--space-4)]"
                >
                  {like}
                </span>
              ))}
            </div>
          </div>
          <ButtonLink
            href={journeyHref}
            label={buildOn ? 'Build flows' : 'See your flows'}
          />
        </section>
      ) : (
        <div>
          <h1 className="type-title">Which one feels like your brand?</h1>
          <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
            {failed
              ? 'GROS could not read your choice just now. Reload the page.'
              : owner
                ? 'Choose one. Your own colors, logo and photos go in it'
                : 'The workspace owner chooses one'}
          </p>
        </div>
      )}
      <ActionAnswers first>
        <ul className={styles.cards}>
          {packs.map((pack) => {
            const mine = pack === chosen
            return (
              <li key={pack.key} className={styles.pack} data-mine={mine}>
                <Sample pack={pack} store={store} />
                <div className="flex items-start justify-between gap-[var(--space-3)] px-1.5 pb-1">
                  <div className="min-w-0">
                    <h2 className="type-heading">{pack.name}</h2>
                    <p className="type-caption mt-0.5 text-[var(--stone)]">
                      {pack.likes.slice(0, 2).join(', ')}
                    </p>
                  </div>
                  {mine ? (
                    <p className="type-body-strong flex h-[var(--control-sm)] shrink-0 items-center gap-[var(--space-2)]">
                      <Lock aria-hidden size={18} strokeWidth={2.2} />
                      Your pack
                    </p>
                  ) : owner && !failed ? (
                    <ActionButton
                      action={chooseDesignPack}
                      label="Choose"
                      spokenLabel={pack.name}
                      size="row"
                      fields={{ pack: pack.key }}
                    />
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      </ActionAnswers>
    </>
  )
}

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

/** A flow's messages as small pictures, in the look the owner chose. */
export function MessageThumb({
  channel,
  pack,
  tall
}: {
  channel: string
  pack: Pack | null
  tall: boolean
}) {
  if (channel !== 'email')
    return (
      <span className={styles.bubble}>
        <span className="w-full" />
        <span className="w-[85%]" />
        <span className="w-1/2" />
      </span>
    )
  const look = (pack ?? packs[0]!).look
  return (
    <span
      className={styles.thumb}
      style={{ background: look.ground, alignItems: items(pack ?? packs[0]!) }}
    >
      <span
        className="h-1 w-6 rounded-[var(--radius-pill)]"
        style={{ background: look.ink }}
      />
      {look.photo === 'none' ? null : (
        <span
          className="w-full rounded-[4px]"
          style={{
            height: tall ? 44 : 30,
            background: tall ? look.tint : look.otherTint
          }}
        />
      )}
      <span className={cn(styles.thumbLine, 'w-full')} />
      <span className={cn(styles.thumbLine, 'w-[70%]')} />
      <span
        className="h-2.5 w-[34px]"
        style={{ borderRadius: look.buttonRadius, background: look.button }}
      />
    </span>
  )
}
