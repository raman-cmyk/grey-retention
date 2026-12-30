import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { buttonClasses } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import {
  checkShopifyNow,
  connectShopifyKey,
  disconnectShopifyStore
} from '@/features/shopify/actions'
import { shopifyNotices } from '@/features/shopify/notices'
import { formatBrandDateTime } from '@/lib/brand-time'
import { KeptField } from './kept-field'
import type { SettingsView } from './page-model'
import { Card } from './settings-card'

/** What the page never offers to save or fill in. */
const plain = {
  autoComplete: 'off',
  spellCheck: false,
  required: true,
  'data-1p-ignore': true,
  'data-lpignore': 'true'
} as const

/** The store's own key; setup offers it too. */
export function KeyForm({ label }: { label: string }) {
  return (
    <div className="flex max-w-xl flex-col gap-[var(--space-4)]">
      <ActionButton action={connectShopifyKey} label={label} clear="always">
        <KeptField
          label="Store address"
          name="shop"
          placeholder="your-store.myshopify.com"
          inputMode="url"
          {...plain}
        />
        <KeptField label="Client ID" name="clientId" {...plain} />
        <Field
          label="Client secret"
          name="clientSecret"
          type="password"
          {...plain}
        />
      </ActionButton>
      <details>
        <summary className="type-body-strong inline-flex min-h-11 cursor-pointer items-center text-[var(--forest)] underline underline-offset-4">
          Where to find these
        </summary>
        <ol className="type-body mt-2 list-decimal space-y-2 pl-5">
          <li>
            Open{' '}
            <a
              className="underline"
              href="https://dev.shopify.com/dashboard"
              target="_blank"
              rel="noreferrer"
            >
              Shopify’s Dev Dashboard
            </a>{' '}
            as the store’s owner. Choose Create app and name it GROS.
          </li>
          <li>
            Under Versions, add the scopes read_products and read_discounts. Add
            write_discounts too if GROS should make discount codes for you. Then
            choose Release.
          </li>
          <li>Choose Install app and pick your store.</li>
          <li>Under Settings, copy the Client ID and the Client secret.</li>
        </ol>
      </details>
    </div>
  )
}

/**
 * SHOPIFY-ACCESS: the brand's Shopify store, read only but for a discount
 * code he has GROS make (OFFER-CODES-001). The owner connects
 * it with the store's own key, or by signing in once Shopify lets GROS.
 */
export function ShopifyCard({
  view,
  notice
}: {
  view: SettingsView
  notice?: string
}) {
  const shopify = view.shopify
  if (!shopify) return null
  const status = shopify.status
  const words =
    notice && Object.hasOwn(shopifyNotices, notice)
      ? shopifyNotices[notice]
      : null
  const store = status?.connected ? status : null
  const working = store?.status === 'connected'
  const zone = view.timezone?.saved ?? 'UTC'
  const signIn = (
    <a
      href="/api/v1/shopify/connect"
      className={buttonClasses(working ? 'outline' : 'main')}
    >
      {store ? 'Sign in again' : 'Sign in with Shopify'}
    </a>
  )
  const keyLabel = working ? 'Change key' : 'Connect Shopify'
  return (
    <Card label="Shopify">
      <div className="flex flex-col gap-[var(--space-5)]">
        <h3 id="shopify" className="type-body-strong text-xl">
          Shopify
        </h3>
        <ActionAnswers>
          {words ? (
            <p
              role={notice === 'shopify-connected' ? 'status' : 'alert'}
              className="type-body"
            >
              {words}
            </p>
          ) : null}
          <p className="type-body text-[var(--stone)]">
            GROS checks your products, stock and discount codes, so it does not
            plan emails around things you have run out of. It changes nothing in
            your store, except that it makes a discount code when you press
            “Make this code”.
          </p>
          {!status ? (
            <p role="status" className="type-body text-[var(--stone)]">
              The Shopify connection could not be read. Reload Settings to try
              again.
            </p>
          ) : store ? (
            <div className="flex flex-col gap-[var(--space-1)]">
              <p className="type-body-strong">{store.shopName}</p>
              <p className="type-caption text-[var(--stone)]">
                {[
                  store.shopDomain,
                  store.keyHint ? `Client ID ends in ${store.keyHint}` : '',
                  !store.live
                    ? 'Sample store. Nothing is read from Shopify.'
                    : store.checkedAt
                      ? `Checked ${formatBrandDateTime(store.checkedAt, zone)}`
                      : ''
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {!working ? (
                <p className="type-body text-[var(--signal-ink)]">
                  Shopify stopped accepting this connection. Connect your store
                  again.
                </p>
              ) : store.canWrite ? (
                <p className="type-body">
                  {store.kind === 'key'
                    ? 'This key can also change your store. GROS only uses that to make a discount code when you press the button. For that, write_discounts is enough.'
                    : 'This sign-in could also change your store. GROS never does.'}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="type-body text-[var(--stone)]">Not connected.</p>
          )}
          {!view.owner ? (
            <p className="type-body text-[var(--stone)]">
              Only the workspace owner can connect Shopify.
            </p>
          ) : !status ? null : (
            <>
              {working ? (
                <ActionButton
                  action={checkShopifyNow}
                  label="Check now"
                  kind="outline"
                />
              ) : null}
              {shopify.signIn ? signIn : null}
              {working || shopify.signIn ? (
                <details>
                  <summary className="type-body-strong inline-flex min-h-11 cursor-pointer items-center text-[var(--forest)] underline underline-offset-4">
                    {working ? 'Change key' : 'Use your store’s own key'}
                  </summary>
                  <div className="mt-4">
                    <KeyForm label={keyLabel} />
                  </div>
                </details>
              ) : (
                <KeyForm label={keyLabel} />
              )}
              {store ? (
                <ActionButton
                  action={disconnectShopifyStore}
                  label="Disconnect"
                  spokenLabel="Shopify"
                  kind="quiet"
                  confirm="Disconnect Shopify? GROS stops reading your store and its key is deleted here. Products GROS already knows stay."
                />
              ) : null}
            </>
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}
