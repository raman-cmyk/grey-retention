import type { Route } from 'next'

/** Legacy detail URLs remain available from audiences and saved links. */
export const campaignsHref: Route = '/plan'

const at = (base: string, id: string) =>
  `/results/${base}/${encodeURIComponent(id)}` as Route

/** A Klaviyo campaign's page. */
export const klaviyoCampaignHref = (id: string) => at('campaigns', id)
/** A flow's page. */
export const flowHref = (id: string) => at('flows', id)
/** One email of a flow (its flow is found from the email). */
export const flowEmailHref = (id: string) => at('flow-emails', id)
/** A metric's page. */
export const metricHref = (id: string) => at('metrics', id)
