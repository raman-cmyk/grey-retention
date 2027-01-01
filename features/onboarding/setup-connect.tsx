import { ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { Progress } from '@/components/gros/progress'
import { CopyButton } from '@/app/(gros)/settings/claude/copy-button'
import { claudeClientId } from '@/features/client-design/oauth'
import {
  claudeUrl,
  stealEmailDesignSkillName
} from '@/features/client-design/skill'
import { skillHref } from '@/features/new-clients/skill-link'
import { KeyForm } from '@/features/settings/shopify-card'
import { KeepFresh } from '@/features/strategy/refresh'
import type { SetupView } from './flow'
import { klaviyoWorking, maxWebsite, siteDomain } from './flow-model'
import { connectSetupKlaviyo, readStoreAgain, saveStore } from './setup-actions'
import { SetupForm } from './setup-form'
import type { ClaudeLink, SetupExtras } from './setup-page'
import {
  Facts,
  OwnerOnly,
  PageEnd,
  Panel,
  setupPath,
  StateWords,
  Title
} from './setup-parts'
import { readerSteps } from './setup-readers'
import styles from './setup.module.css'

/**
 * The first page of setup and the two beside it (ONB-NEW-001): the store's
 * website and Klaviyo (needed), Shopify and Claude (optional), then what
 * GROS is reading. Every state is a saved record, never a timer.
 */
export function ConnectStep({
  view,
  extras
}: {
  view: SetupView
  extras: SetupExtras
}) {
  const site = siteDomain(view.brand?.domain)
  const klaviyo = klaviyoWorking(view.klaviyo, view.liveKeys)
  return (
    <>
      <Title text="Connect your store" />
      <Panel
        id="website"
        title="Website"
        end={site ? <StateWords state="ok" words="Saved" /> : null}
      >
        {site ? (
          <Facts
            items={[
              ['Your store’s address', site],
              ['Store name', view.brand?.name || view.workspaceName]
            ]}
          />
        ) : null}
        {!view.owner ? (
          site ? null : (
            <p className={styles.note}>Not saved yet</p>
          )
        ) : site ? (
          <details className={styles.more}>
            <summary>Change website</summary>
            <WebsiteForm view={view} />
          </details>
        ) : (
          <WebsiteForm view={view} />
        )}
      </Panel>
      <KlaviyoPanel view={view} working={klaviyo} />
      <ShopifyPanel owner={view.owner} shopify={extras.shopify} />
      <Panel
        id="claude"
        title="Claude"
        note="Studies your ads and designs your emails"
        end={
          extras.claude?.connected ? (
            <StateWords state="ok" words="Connected" />
          ) : view.owner ? (
            <ButtonLink
              href={setupPath('claude')}
              label="Connect Claude"
              kind="outline"
              size="row"
            />
          ) : (
            <StateWords state="none" words="Not connected" />
          )
        }
      />
      {!view.owner ? (
        <OwnerOnly />
      ) : (
        <PageEnd note="Drafts only. Nothing sends">
          {site && klaviyo ? (
            <ButtonLink href={setupPath('learn')} label="Read my store" />
          ) : view.keyCheck === 'off' && site ? (
            <ButtonLink href="/home" label="Open Home" />
          ) : null}
        </PageEnd>
      )}
    </>
  )
}

function WebsiteForm({ view }: { view: SetupView }) {
  return (
    <div className={styles.form}>
      <SetupForm
        action={saveStore}
        label="Save store"
        fields={[
          {
            name: 'website',
            label: 'Your store’s address',
            defaultValue: view.brand?.domain ?? '',
            inputMode: 'url',
            autoComplete: 'url',
            spellCheck: false,
            maxLength: maxWebsite,
            required: true
          },
          {
            name: 'name',
            label: 'Store name',
            defaultValue: view.brand?.name || view.workspaceName,
            autoComplete: 'organization',
            maxLength: 120,
            required: true
          }
        ]}
      />
    </div>
  )
}

function KlaviyoPanel({
  view,
  working
}: {
  view: SetupView
  working: boolean
}) {
  const k = view.klaviyo
  const problem =
    k?.keyStatus === 'refused'
      ? 'Klaviyo key stopped working. Reconnect with a new key.'
      : k?.status === 'expired'
        ? 'This connection has expired. Paste a new key to reconnect.'
        : k?.status === 'error'
          ? 'This connection stopped working. Paste a new key to reconnect.'
          : k?.status === 'connected' && !working
            ? 'Sample connection. Paste your real key to connect your Klaviyo.'
            : null
  return (
    <Panel
      id="klaviyo"
      title="Klaviyo"
      note={working ? undefined : 'Your products, shoppers and past emails'}
      end={
        working ? (
          <StateWords state="ok" words="Connected" />
        ) : problem ? (
          <StateWords state="needs" words="Needs you" />
        ) : (
          <StateWords state="none" words="Not connected" />
        )
      }
    >
      {working && k ? (
        <>
          <Facts
            items={[
              ['Account', k.accountLabel ?? 'Sample account'],
              ['Key', k.keyHint ?? 'Saved']
            ]}
          />
          {k.mode === 'sample' ? (
            <p className={styles.note}>
              Sample data. Nothing is sent to Klaviyo.
            </p>
          ) : null}
        </>
      ) : null}
      {problem ? (
        <p className="type-body text-[var(--signal-ink)]">{problem}</p>
      ) : null}
      {working || !view.owner ? null : view.keyCheck === 'off' ? (
        <p className={styles.note}>
          Connecting Klaviyo is not switched on yet.
        </p>
      ) : (
        <div className={styles.form}>
          <SetupForm
            action={connectSetupKlaviyo}
            label={problem ? 'Reconnect' : 'Connect Klaviyo'}
            keepOnError={false}
            fields={[
              {
                name: 'apiKey',
                label: 'Private API key',
                type: 'password',
                autoComplete: 'off',
                spellCheck: false,
                required: true
              }
            ]}
          />
          <details className={styles.more}>
            <summary>Where to find it</summary>
            <ol className={styles.how}>
              <li>
                <span>
                  Open{' '}
                  <a
                    href="https://www.klaviyo.com/settings/account/api-keys"
                    target="_blank"
                    rel="noreferrer"
                  >
                    API keys in Klaviyo
                    <span className="sr-only"> (opens a new tab)</span>
                  </a>
                </span>
              </li>
              <li>
                <span>Press Create Private API Key and choose Full Access</span>
              </li>
              <li>
                <span>Copy the key and paste it here</span>
              </li>
            </ol>
          </details>
          <p className={styles.note}>
            {view.keyCheck === 'live'
              ? 'GROS checks the key with Klaviyo, then keeps it encrypted.'
              : 'Sample mode: only the key’s format is checked.'}
          </p>
        </div>
      )}
    </Panel>
  )
}

function ShopifyPanel({
  owner,
  shopify
}: {
  owner: boolean
  shopify: SetupExtras['shopify']
}) {
  // Off for this GROS: nothing he could do, so nothing is offered.
  if (shopify?.mode === 'off') return null
  const status = shopify?.status
  const store = status?.connected ? status : null
  const working = store?.status === 'connected'
  return (
    <Panel
      id="shopify"
      title="Shopify"
      note={store?.shopName ?? 'Stock, prices, photos and codes'}
      end={
        !shopify || !status ? (
          <StateWords state="none" words="Could not be read" />
        ) : working ? (
          <StateWords state="ok" words="Connected" />
        ) : store ? (
          <StateWords state="needs" words="Connect again" />
        ) : shopify.signIn && owner ? (
          <a
            href="/api/v1/shopify/connect"
            className={buttonClasses('outline', 'row')}
          >
            Connect Shopify
          </a>
        ) : (
          <StateWords state="none" words="Not connected" />
        )
      }
    >
      {owner && status && !working ? (
        <details className={styles.more}>
          <summary>
            {shopify?.signIn ? 'Use your store’s own key' : 'Connect Shopify'}
          </summary>
          <div className={styles.form}>
            <KeyForm label="Save Shopify key" />
          </div>
        </details>
      ) : null}
    </Panel>
  )
}

const testPrompt =
  'Call get_pending_jobs on the GROS connector and tell me in one line whether it answered. Do nothing else.'

/** Connect Claude: four small things, each marked only when GROS knows it. */
export function ClaudeStep({
  view,
  claude,
  next
}: {
  view: SetupView
  claude: ClaudeLink | null | undefined
  /** The next page once the store is connected; else back to Connect. */
  next: 'learn' | 'connect'
}) {
  const works = !!claude?.lastSeen
  return (
    <>
      <Title text="Connect Claude" />
      {!view.owner ? (
        <OwnerOnly />
      ) : !claude?.url ? (
        <p className="type-body text-[var(--stone)]">
          {claude
            ? 'Connecting Claude is not switched on yet.'
            : 'Your Claude connection could not be read just now. Open this page again in a minute.'}
        </p>
      ) : (
        <ol className={styles.tasks}>
          <li>
            <div className={styles.task}>
              <div>
                <h2>Add GROS to your Claude</h2>
                <p className={styles.note}>
                  In Claude, open Settings, Connectors, then Add custom
                  connector. Choose your own OAuth client.
                </p>
              </div>
              {claude.connected ? (
                <StateWords state="ok" words="Done" />
              ) : (
                <a
                  href="https://claude.ai/settings/connectors"
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClasses('outline', 'row')}
                >
                  Open Claude
                </a>
              )}
            </div>
            {claude.connected ? null : (
              <div className={styles.copies}>
                <Copy label="Connector URL" value={claude.url} />
                <Copy label="Client ID" value={claudeClientId} />
              </div>
            )}
          </li>
          <li>
            <div className={styles.task}>
              <div>
                <h2>Add the GROS skill</h2>
                <p className={styles.note}>
                  {claude.skill
                    ? 'Download it. In Claude, open Settings, Capabilities, then Skills, and upload the file'
                    : `Switch on ${stealEmailDesignSkillName} in Claude under Skills`}
                </p>
              </div>
              {claude.skill ? (
                <a
                  href={skillHref}
                  download
                  className={buttonClasses('outline', 'row')}
                >
                  Download skill
                </a>
              ) : null}
            </div>
          </li>
          <li>
            <div className={styles.task}>
              <div>
                <h2>Add Claude to your Chrome</h2>
                <p className={styles.note}>So it can read your ads</p>
              </div>
              <a
                href="https://claude.ai/chrome"
                target="_blank"
                rel="noreferrer"
                className={buttonClasses('outline', 'row')}
              >
                Get the extension
              </a>
            </div>
          </li>
          <li>
            <div className={styles.task}>
              <div>
                <h2>Test it</h2>
                <p className={styles.note}>
                  {works
                    ? 'Your Claude reached GROS'
                    : 'Claude opens with a short test. Send it, then come back'}
                </p>
              </div>
              {works ? (
                <StateWords state="ok" words="It works" />
              ) : claude.connected ? (
                <a
                  href={claudeUrl(testPrompt)}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClasses('outline', 'row')}
                >
                  Run test
                </a>
              ) : (
                <StateWords state="none" words="Add GROS first" />
              )}
            </div>
            {works ? null : <KeepFresh />}
          </li>
        </ol>
      )}
      <Panel
        id="claude-reads"
        title="What Claude will read"
        note="Read only. It never changes an ad, a page or a setting."
      >
        <ul className={styles.plain}>
          <li>Meta Ads Manager, last 12 months</li>
          <li>Your store and product pages</li>
          <li>Your public reviews</li>
        </ul>
      </Panel>
      <PageEnd note="No Claude? You answer more questions yourself">
        <ButtonLink
          href={setupPath(next)}
          label={next === 'learn' ? 'Study my brand' : 'Back to Connect'}
        />
      </PageEnd>
    </>
  )
}

function Copy({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.copy}>
      <label>
        <span>{label}</span>
        <input readOnly spellCheck={false} value={value} />
      </label>
      <CopyButton value={value} label={`Copy ${label}`} kind="quiet" />
    </div>
  )
}

/** What GROS is reading now, from the readers' own records. */
export function LearnStep({
  view,
  extras
}: {
  view: SetupView
  extras: SetupExtras
}) {
  const steps = readerSteps(view)
  const running = steps.some((s) => s.state === 'now' || s.state === 'next')
  const shopify = extras.shopify?.status
  return (
    <>
      <Title text={running ? 'Studying your brand' : 'Your brand is read'} />
      {running ? (
        <p className={styles.intro}>You can go on while this runs.</p>
      ) : null}
      <section className={styles.card} aria-label="What GROS reads">
        <div className={styles.inner}>
          {view.reading ? (
            <Progress
              title="GROS"
              steps={steps}
              retry={
                view.owner ? (
                  <ActionButton
                    action={readStoreAgain}
                    label="Try again"
                    kind="outline"
                    size="row"
                  />
                ) : undefined
              }
            />
          ) : (
            <p className="type-body text-[var(--stone)]">
              What GROS is reading could not be shown just now.
            </p>
          )}
        </div>
      </section>
      <Panel id="also" title="Connections">
        <ul className={styles.rows}>
          {extras.shopify?.mode === 'off' ? null : (
            <li className={styles.row}>
              <strong>Shopify</strong>
              {shopify?.connected && shopify.status === 'connected' ? (
                <StateWords state="ok" words="Connected" />
              ) : (
                <StateWords state="none" words="Not connected" />
              )}
            </li>
          )}
          <li className={styles.row}>
            <strong>Your Claude</strong>
            {extras.claude?.connected ? (
              <StateWords state="ok" words="Connected" />
            ) : view.owner ? (
              <ButtonLink
                href={setupPath('claude')}
                label="Connect Claude"
                kind="outline"
                size="row"
              />
            ) : (
              <StateWords state="none" words="Not connected" />
            )}
          </li>
        </ul>
      </Panel>
      {running ? <KeepFresh tries={100} /> : null}
      <PageEnd>
        <ButtonLink href={setupPath()} label="See what we found" />
      </PageEnd>
    </>
  )
}
