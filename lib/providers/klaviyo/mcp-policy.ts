import { z } from 'zod'

/** Named account operations only. Provider annotations never grant authority. */
export const mcpReadGroups = {
  account: ['get_account_details'],
  campaigns: [
    'get_campaigns',
    'get_campaign',
    'get_campaign_messages',
    'get_campaign_message',
    'get_campaign_audience',
    'get_audience_for_campaign_message',
    'get_campaign_recipient_estimation'
  ],
  flows: ['get_flows', 'get_flow', 'get_flow_action', 'get_flow_message'],
  audiences: [
    'get_lists',
    'get_list',
    'get_segments',
    'get_segment',
    'get_flows_triggered_by_list',
    'get_flows_triggered_by_segment'
  ],
  catalog: [
    'get_catalog_items',
    'get_catalog_item',
    'get_catalog_variants',
    'get_catalog_variant',
    'get_catalog_categories'
  ],
  forms: ['get_forms', 'get_form', 'get_form_version'],
  brand: [
    'get_brand_voice',
    'get_brand_email_defaults',
    'get_brand_colors',
    'get_brand_logos',
    'list_email_templates',
    'get_email_template'
  ],
  reporting: [
    'get_metrics',
    'get_metric',
    'query_metric_aggregates',
    'get_campaign_report',
    'get_flow_report',
    'query_form_values',
    'query_form_series',
    'query_segment_values',
    'query_segment_series',
    'ask_analytics_question'
  ]
} as const
export const mcpReadNames = Object.values(
  mcpReadGroups
).flat() as readonly string[]
export const draftToolNames = [
  'create_email_template',
  'create_or_update_dnd_email_template',
  'create_campaign',
  'create_flow',
  'create_or_update_segment',
  'create_or_update_form'
] as const
export type DraftToolName = (typeof draftToolNames)[number]
export const draftStepSchema = z
  .object({
    tool: z.enum(draftToolNames),
    label: z.string().trim().min(1).max(160),
    argumentsJson: z.string().min(2).max(20000)
  })
  .strict()
export type DraftStep = z.infer<typeof draftStepSchema>

export function mcpArguments(text: string): Record<string, unknown> {
  if (text.length > 20000) throw new Error('The tool inputs are too large.')
  const value: unknown = JSON.parse(text)
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Tool inputs must be an object.')
  const visit = (node: unknown, depth = 0) => {
    if (depth > 25) throw new Error('Tool inputs are nested too deeply.')
    if (Array.isArray(node)) return node.forEach((v) => visit(v, depth + 1))
    if (!node || typeof node !== 'object') return
    for (const [key, child] of Object.entries(node)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key))
        throw new Error('Unsupported tool input.')
      visit(child, depth + 1)
    }
  }
  visit(value)
  return value as Record<string, unknown>
}

/** New objects only. Existing/live objects cannot be edited by a draft job. */
export function checkDraftStep(step: DraftStep) {
  draftStepSchema.parse(step)
  const args = mcpArguments(step.argumentsJson)
  const checkWrapper = (value: unknown, depth = 0): void => {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      depth > 4
    )
      return
    const object = value as Record<string, unknown>
    if (object.id !== undefined && object.id !== null && object.id !== '')
      throw new Error('An existing object cannot be replaced by this proposal.')
    for (const key of ['body', 'data', 'input', 'request'])
      checkWrapper(object[key], depth + 1)
  }
  checkWrapper(args)
  for (const key of [
    'id',
    'template_id',
    'campaign_id',
    'flow_id',
    'segment_id',
    'form_id'
  ])
    if (args[key] !== undefined && args[key] !== null && args[key] !== '')
      throw new Error(
        'Create a new draft instead of changing an existing object.'
      )
  // API-shaped wrappers must not smuggle in an update target either.
  for (const wrapper of [
    args.data,
    (args.body as Record<string, unknown> | undefined)?.data
  ])
    if (wrapper && typeof wrapper === 'object' && 'id' in wrapper && wrapper.id)
      throw new Error('An existing object cannot be replaced by this proposal.')
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (
        [
          'send_options',
          'send_time',
          'send_times',
          'scheduled_at',
          'publish',
          'is_live',
          'send_now'
        ].includes(key)
      )
        throw new Error(
          'Sending, scheduling and publishing are separate actions.'
        )
      if (key === 'status' && value !== null && value !== 'draft')
        throw new Error('Every new flow and message must stay in draft.')
      visit(value)
    }
  }
  visit(args)
  if (step.tool === 'create_or_update_segment') {
    const data = args.data as
      { attributes?: { definition?: unknown } } | undefined
    const definition = (args.definition ?? data?.attributes?.definition) as
      { condition_groups?: { conditions?: unknown[] }[] } | undefined
    const eligible = definition?.condition_groups?.some(
      (group) =>
        group.conditions?.length === 1 &&
        group.conditions.some((condition) => {
          const c = condition as {
            type?: string
            consent?: { channel?: string; can_receive_marketing?: boolean }
          }
          return (
            c.type === 'profile-marketing-consent' &&
            c.consent?.channel === 'email' &&
            c.consent.can_receive_marketing === true
          )
        })
    )
    if (!eligible)
      throw new Error(
        'Include a separate AND condition requiring email-marketing eligibility.'
      )
  }
  if (step.tool === 'create_campaign') {
    const hasAudience = (node: unknown): boolean => {
      if (Array.isArray(node)) return node.some(hasAudience)
      return (
        !!node &&
        typeof node === 'object' &&
        Object.entries(node).some(
          ([k, v]) =>
            (k === 'included' && Array.isArray(v) && v.length > 0) ||
            hasAudience(v)
        )
      )
    }
    if (!hasAudience(args))
      throw new Error(
        'Choose an explicit audience before creating a campaign draft.'
      )
  }
  return args
}

/** References resolve only to IDs returned by earlier approved creation steps. */
export function resolveDraftReferences(
  value: unknown,
  created: readonly string[]
): unknown {
  if (typeof value === 'string' && value.startsWith('$created.')) {
    const match = /^\$created\.(\d+)\.id$/.exec(value)
    const id = match ? created[Number(match[1])] : null
    if (!id || !/^[A-Za-z0-9_-]{1,80}$/.test(id))
      throw new Error('A required earlier draft has not been created.')
    return id
  }
  if (Array.isArray(value))
    return value.map((v) => resolveDraftReferences(v, created))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        resolveDraftReferences(v, created)
      ])
    )
  return value
}
