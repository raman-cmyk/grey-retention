import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { connectHref, Row } from './parts'
import { popupIcon } from './slot-icons'
import type { SitePopup, SitePopups } from './site-popups'

/** FLOW-110: the Visitors stage: the popup on the website, or that none is. */

const n = (value: number) => value.toLocaleString('en-GB')
const many = (value: number, word: string) =>
  `${n(value)} ${word}${value === 1 ? '' : 's'}`

/** Under the Visitors dot. */
export function popupsCaption(popups: SitePopups | null) {
  if (popups?.live.length) return `${many(popups.live.length, 'popup')} live`
  if (!popups || popups.unread) return 'Popups not checked'
  return popups.tools.length ? 'Popup app found' : 'No popup live'
}

function numbers({ from, stats }: SitePopup) {
  if (!stats) return null
  return `${many(stats.views, 'view')}, ${many(stats.submissions, 'sign-up')}${
    from === 'klaviyo' ? ' in 30 days' : ''
  }`
}

/** The plain answer when no live popup was found. */
function None({ popups }: { popups: SitePopups | null }) {
  const unread = !popups || popups.unread
  const title = unread
    ? 'GROS could not check for a popup'
    : popups.tools.length
      ? 'No popup is live in Klaviyo or GROS'
      : popups.site
        ? 'No popup is live on your website'
        : 'No popup is live in Klaviyo or GROS'
  const line = unread
    ? (popups?.unread?.reason ?? 'Try again in a minute.')
    : [
        popups.off
          ? `${many(popups.off, 'form')} in Klaviyo ${popups.off === 1 ? 'is' : 'are'} off.`
          : null,
        popups.site ? null : 'GROS could not open your website to look there.'
      ]
        .filter(Boolean)
        .join(' ') || undefined
  return (
    <Row icon={popupIcon} title={title} line={line}>
      {popups?.unread?.settings ? (
        <ButtonLink
          href={connectHref}
          label="Open Settings"
          kind="outline"
          size="row"
        />
      ) : null}
    </Row>
  )
}

export function Visitors({ popups }: { popups: SitePopups | null }) {
  const found = !!popups && popups.live.length > 0
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-3)]">
        <h2 className="type-number-md">Popups for visitors</h2>
        <ButtonLink
          href="/popups"
          label={found ? 'See popups' : 'Make a popup'}
          kind={found ? 'outline' : 'main'}
        />
      </div>
      <ul className="gros-rows mt-[var(--space-5)] flex flex-col">
        {found ? null : <None popups={popups} />}
        {popups?.live.map((p) => (
          <Row
            icon={popupIcon}
            key={p.id}
            title={p.says ?? p.name}
            line={
              p.from === 'gros'
                ? p.says
                  ? `Yours in GROS: “${p.name}”`
                  : 'Yours in GROS'
                : p.says
                  ? `Yours in Klaviyo: “${p.name}”`
                  : 'Yours in Klaviyo'
            }
            status="live"
            sends={numbers(p)}
          >
            {p.from === 'gros' ? (
              <ButtonLink
                href={`/popups/${p.id}` as Route}
                label="Open"
                spoken={`Open: ${p.name}`}
                kind="outline"
                size="row"
              />
            ) : null}
          </Row>
        ))}
        {popups?.waiting.map((p) => (
          <Row
            icon={popupIcon}
            key={p.id}
            title={p.name}
            line="On in GROS, but your website has not shown it yet"
          >
            <ButtonLink
              href={`/popups/${p.id}` as Route}
              label="Open"
              spoken={`Open: ${p.name}`}
              kind="outline"
              size="row"
            />
          </Row>
        ))}
        {popups?.tools.map((name) => (
          <Row
            icon={popupIcon}
            key={name}
            title={`${name} is on your website`}
            line="It may show a popup. GROS cannot see inside it"
          />
        ))}
        {popups?.backInStock.map((name) => (
          <Row
            icon={popupIcon}
            key={name}
            title={name}
            line="Yours in Klaviyo. Opens only when a shopper asks about a sold-out product"
          />
        ))}
      </ul>
      {found && popups.unread ? (
        <p className="type-caption mt-[var(--space-4)] text-[var(--stone)]">
          There may be more. {popups.unread.reason}
        </p>
      ) : null}
    </Card>
  )
}
