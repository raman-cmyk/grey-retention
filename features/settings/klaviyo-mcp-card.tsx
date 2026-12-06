import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { Button, buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { disconnectKlaviyoMcp } from '@/features/klaviyo/connections/mcp-actions'
import { mcpConnectionNotices } from '@/features/klaviyo/connections/mcp-state'
import { formatBrandDate } from '@/lib/brand-time'
import type { SettingsView } from './page-model'

export function KlaviyoMcpCard({
  view,
  notice
}: {
  view: SettingsView
  notice?: string
}) {
  const k = view.klaviyo
  const apiReady =
    k?.mode === 'live' && k.status === 'connected' && k.keyStatus === 'active'
  const mcp = view.mcp
  const authorized = mcp?.configured && mcp.matched && apiReady
  const words = notice ? mcpConnectionNotices[notice] : null
  return (
    <Card label="Klaviyo MCP">
      <div className="flex flex-col gap-[var(--space-5)]">
        <h2 id="klaviyo-mcp" className="type-heading">
          Klaviyo MCP
        </h2>
        <ActionAnswers>
          {words ? (
            <p
              role={
                notice === 'mcp-failed' || notice === 'mcp-account-mismatch'
                  ? 'alert'
                  : 'status'
              }
              className="type-body"
            >
              {words}
            </p>
          ) : null}
          <p className="type-body text-[var(--stone)]">
            Give Ask GROS an additional connection to Klaviyo’s account tools.
            Authorize the same account as your API key.
          </p>
          {view.demo ? (
            <p className="type-body text-[var(--stone)]">
              MCP is available with a live Klaviyo connection.
            </p>
          ) : !mcp ? (
            <p role="status" className="type-body text-[var(--stone)]">
              MCP status could not be read. Reload Settings to try again.
            </p>
          ) : authorized ? (
            <div>
              <p className="type-body-strong">
                Authorized for {k.accountLabel ?? 'your Klaviyo account'}
              </p>
              {mcp.authorizedAt ? (
                <p className="type-caption text-[var(--stone)]">
                  Authorized{' '}
                  {formatBrandDate(
                    mcp.authorizedAt,
                    view.timezone?.saved ?? 'UTC'
                  )}
                  . Access refreshes when needed.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="type-body text-[var(--stone)]">
              {mcp.configured
                ? 'Reconnect MCP to the Klaviyo account currently connected through your API key.'
                : 'Not authorized yet.'}
            </p>
          )}
          {!apiReady ? (
            <p className="type-body text-[var(--stone)]">
              Connect or reconnect your live Klaviyo API key above before
              authorizing MCP.
            </p>
          ) : null}
          <details className="type-caption text-[var(--stone)]">
            <summary className="cursor-pointer text-[var(--forest)]">
              What access am I allowing?
            </summary>
            <p className="mt-2">
              Klaviyo’s consent screen may request broad read and write
              permissions. GROS reads account data automatically. Creating new
              drafts requires the owner to review and confirm the saved work,
              and draft export must be enabled on the server. Chat does not send
              campaigns or activate flows. Review the requested access in
              Klaviyo before approving.
            </p>
            <p className="mt-2">
              Disconnecting removes saved access and pending authorizations from
              GROS. In-progress requests may finish. Manage the authorization in
              Klaviyo too if you want to revoke its grant there.
            </p>
          </details>
          {view.owner ? (
            <div className="flex flex-wrap items-center gap-[var(--space-3)]">
              {apiReady && mcp && !view.demo ? (
                <a
                  href="/api/v1/klaviyo-mcp/connect?from=connections"
                  className={buttonClasses(authorized ? 'outline' : 'main')}
                >
                  {mcp.configured
                    ? 'Reconnect Klaviyo MCP'
                    : 'Connect Klaviyo MCP'}
                </a>
              ) : (
                <Button label="Connect Klaviyo MCP" disabled />
              )}
              {mcp?.configured && !view.demo ? (
                <ActionButton
                  action={disconnectKlaviyoMcp}
                  label="Disconnect MCP"
                  kind="quiet"
                  confirm="Disconnect Klaviyo MCP? Saved MCP access and pending authorizations will be removed from GROS. Your API connection is unchanged."
                />
              ) : null}
            </div>
          ) : (
            <p className="type-body text-[var(--stone)]">
              Only the workspace owner can manage Klaviyo MCP.
            </p>
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}
