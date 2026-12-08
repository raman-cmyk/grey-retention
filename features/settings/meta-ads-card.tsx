import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { Button, buttonClasses } from '@/components/gros/button'
import {
  chooseMetaAdAccountAction,
  disconnectMetaAdsAction
} from '@/features/meta-ads/actions'
import { metaNotices } from '@/features/meta-ads/notices'
import { formatBrandDate } from '@/lib/brand-time'
import { Card } from './settings-card'
import type { SettingsView } from './page-model'

/**
 * META-ADS-001: the brand's Meta ad account. The owner connects it with
 * Facebook (read only); GROS reads its ads and their results at once and
 * every week.
 */
export function MetaAdsCard({
  view,
  notice
}: {
  view: SettingsView
  notice?: string
}) {
  const meta = view.meta
  const status = meta?.status
  const zone = view.timezone?.saved ?? 'UTC'
  const words =
    notice && Object.hasOwn(metaNotices, notice) ? metaNotices[notice] : null
  const connected = status?.connected ? status : null
  const expired = connected?.status === 'expired'
  const choosing =
    connected && !expired && !connected.accountId ? meta?.accounts : null
  return (
    <Card label="Meta ads">
      <div className="flex flex-col gap-[var(--space-5)]">
        <h3 id="meta-ads" className="type-body-strong text-xl">
          Meta ads
        </h3>
        <ActionAnswers>
          {words ? (
            <p
              role={
                notice === 'meta-failed' || notice === 'meta-no-accounts'
                  ? 'alert'
                  : 'status'
              }
              className="type-body"
            >
              {words}
            </p>
          ) : null}
          <p className="type-body text-[var(--stone)]">
            GROS reads the ads in your Meta ad account, with what each one spent
            and brought back, so it learns which ads win. Read only: GROS never
            changes your ads.
          </p>
          {view.demo ? (
            <p className="type-body text-[var(--stone)]">
              Meta ads are available in a real workspace.
            </p>
          ) : !meta ? (
            <p role="status" className="type-body text-[var(--stone)]">
              The Meta connection could not be read. Reload Settings to try
              again.
            </p>
          ) : !meta.ready ? (
            <p className="type-body text-[var(--stone)]">
              Meta is not set up for GROS yet.
            </p>
          ) : connected && connected.accountId && !expired ? (
            <div>
              <p className="type-body-strong">
                Reading {connected.accountName ?? 'your ad account'}
              </p>
              <p className="type-caption text-[var(--stone)]">
                Connected {formatBrandDate(connected.connectedAt, zone)}
                {connected.expiresAt
                  ? `. Meta asks you to sign in again by ${formatBrandDate(connected.expiresAt, zone)}.`
                  : '.'}
              </p>
            </div>
          ) : expired ? (
            <p className="type-body">
              Meta stopped accepting the login. Connect again to keep reading
              your ads.
            </p>
          ) : choosing && choosing.length ? null : connected ? (
            <p className="type-body">
              Meta is connected. Choose the ad account GROS should read.
            </p>
          ) : (
            <p className="type-body text-[var(--stone)]">Not connected.</p>
          )}
          {view.owner && choosing && choosing.length ? (
            <ActionButton
              action={chooseMetaAdAccountAction}
              label="Read this ad account"
            >
              <fieldset className="flex flex-col gap-[var(--space-2)]">
                <legend className="type-body-strong mb-[var(--space-2)]">
                  Which ad account is this brand’s?
                </legend>
                {choosing.map((a, i) => (
                  <label
                    key={a.id}
                    className="type-body flex items-center gap-[var(--space-2)]"
                  >
                    <input
                      type="radio"
                      name="account"
                      value={a.id}
                      defaultChecked={i === 0}
                    />
                    {a.name}
                    {a.currency ? (
                      <span className="type-caption text-[var(--stone)]">
                        {a.currency}
                      </span>
                    ) : null}
                  </label>
                ))}
              </fieldset>
            </ActionButton>
          ) : null}
          {view.owner ? (
            <div className="flex flex-wrap items-center gap-[var(--space-3)]">
              {meta?.ready && !view.demo ? (
                <>
                  <a
                    href="/api/v1/meta-ads/connect"
                    className={buttonClasses(
                      connected && !expired ? 'outline' : 'main'
                    )}
                  >
                    {connected ? 'Connect again' : 'Connect Meta'}
                  </a>
                  {connected ? (
                    <ActionButton
                      action={disconnectMetaAdsAction}
                      label="Disconnect Meta"
                      kind="quiet"
                      confirm="Disconnect Meta? GROS stops reading your ads. What it already learned stays."
                    />
                  ) : null}
                </>
              ) : (
                <Button label="Connect Meta" disabled />
              )}
            </div>
          ) : (
            <p className="type-body text-[var(--stone)]">
              Only the workspace owner can connect Meta.
            </p>
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}
