// Optional local PostgreSQL smoke test. Uses an installed PGlite through
// PGLITE_MODULE; no application or lockfile dependency is added. The actual
// new migration and prerequisite table DDL run in an isolated WASM Postgres.
// Run the full Supabase/pgTAP suite as the release gate.
const { PGlite } = await import(
  process.env.PGLITE_MODULE ?? '@electric-sql/pglite'
)
import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const db = new PGlite()
const root = fileURLToPath(new URL('..', import.meta.url))
await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema private;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select current_setting('request.jwt.claim.role',true)$$;
create type public.tenant_role as enum ('owner','staff');
create table public.tenants(id uuid primary key,timezone text not null,status text not null default 'active');
create table public.profiles(id uuid primary key,status text not null default 'active');
create table public.tenant_memberships(tenant_id uuid,profile_id uuid,role public.tenant_role,status text);
create function private.is_active_member(t uuid,roles public.tenant_role[] default null) returns boolean language sql stable security definer set search_path='' as $$
select exists(select 1 from public.tenant_memberships m join public.tenants w on w.id=m.tenant_id where m.tenant_id=t and m.profile_id=auth.uid() and m.status='active' and w.status='active' and (roles is null or m.role=any(roles)))$$;
create table public.competitor_emails(id uuid primary key,removed_at timestamptz,synthetic boolean not null default false);
grant usage on schema auth,private to authenticated,service_role;
grant execute on function private.is_active_member(uuid,public.tenant_role[]) to authenticated;
`)
const commands = await fs.readFile(
  root + '/supabase/migrations/20260914090011_integrated_acceptance.sql',
  'utf8'
)
await db.exec(
  commands.slice(
    0,
    commands.indexOf('create or replace function private.worker_access')
  )
)
// Real prerequisite table DDL, without unrelated historical commands and policies.
for (const [file, table] of [
  ['20260914090056_strategy_runs.sql', 'strategy_runs'],
  ['20260914090058_email_builds.sql', 'email_builds'],
  ['20260914090143_reference_campaigns.sql', 'reference_campaigns']
]) {
  const source = await fs.readFile(
    root + '/supabase/migrations/' + file,
    'utf8'
  )
  const start = source.indexOf('create table public.' + table)
  const end = source.indexOf('\n);', start) + 3
  await db.exec(source.slice(start, end))
}
await db.exec(
  "alter table public.email_builds add column mode text not null default 'scratch' check(mode in ('scratch','copy','remix'));"
)
await db.exec(
  await fs.readFile(
    root + '/supabase/migrations/20261216093948_campaign_setups.sql',
    'utf8'
  )
)
await db.exec(
  await fs.readFile(
    root + '/supabase/migrations/20261216093951_campaign_sms_drafts.sql',
    'utf8'
  )
)
await db.exec(
  await fs.readFile(
    root +
      '/supabase/migrations/20261216093952_campaign_sms_klaviyo_drafts.sql',
    'utf8'
  )
)
const owner = '00000000-0000-4000-8000-000000000001',
  staff = '00000000-0000-4000-8000-000000000005',
  other = '00000000-0000-4000-8000-000000000004',
  tenant = '00000000-0000-4000-8000-000000000101',
  tenant2 = '00000000-0000-4000-8000-000000000102'
await db.query(
  `insert into tenants values ($1,'America/New_York','active'),($2,'UTC','active')`,
  [tenant, tenant2]
)
for (const id of [owner, staff, other])
  await db.query('insert into profiles values ($1)', [id])
await db.query(
  `insert into tenant_memberships values ($1,$2,'owner','active'),($1,$3,'staff','active'),($4,$5,'owner','active')`,
  [tenant, owner, staff, tenant2, other]
)
let checks = 0
const ok = (value) => {
  assert.ok(value)
  checks++
}
const as = async (role, id = owner) => {
  await db.exec('reset role')
  await db.query(
    "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",
    [id, role]
  )
  await db.exec('set role ' + role)
}
const q = async (sql, args = []) => (await db.query(sql, args)).rows
const fail = async (sql, args, code) => {
  await assert.rejects(
    () => q(sql, args),
    (e) => e.code === code
  )
  checks++
}
const input = {
  mode: 'single',
  title: 'Example launch',
  brief: 'Introduce the verified product.',
  date: '2099-04-01',
  time: '10:00',
  channel: 'email_text',
  playbook: null,
  intensity: 'balanced',
  productIds: ['product-one'],
  audience: 'Engaged90',
  offerCode: null,
  reference: null,
  references: {},
  skipped: []
}
const request = '00000000-0000-4000-8000-000000009001'
await as('authenticated')
const [{ id }] = await q(
  'select public.save_campaign_setup($1,$2,null,0,$3) as id',
  [tenant, request, input]
)
ok(
  (
    await q('select public.save_campaign_setup($1,$2,null,0,$3) as id', [
      tenant,
      request,
      input
    ])
  )[0].id === id
)
await fail(
  'select public.save_campaign_setup($1,$2,null,0,$3)',
  [tenant, request, { ...input, title: 'Different' }],
  'PT409'
)
await fail('update public.campaign_setups set revision=99', [], '42501')
await as('authenticated', staff)
ok((await q('select * from campaign_setups')).length === 0)
await fail(
  'select public.save_campaign_setup($1,$2,null,0,$3)',
  [tenant, request, input],
  '42501'
)
await as('authenticated', other)
ok((await q('select * from campaign_setups')).length === 0)
await fail(
  'select public.archive_campaign_setup($1,$2,1)',
  [tenant, id],
  '42501'
)
await as('authenticated')
await q('select public.save_campaign_setup($1,$2,$3,1,$4)', [
  tenant,
  request,
  id,
  input
])
await fail(
  'select public.save_campaign_setup($1,$2,$3,1,$4)',
  [tenant, request, id, input],
  'PT409'
)
await fail(
  'select public.submit_campaign_setup($1,$2,$3,2,$4)',
  [tenant, owner, id, {}],
  '42501'
)
const preview = {
  timezone: 'America/New_York',
  messages: [
    {
      index: 0,
      title: 'Example launch',
      goal: input.brief,
      channel: 'email_text',
      date: '2099-04-01',
      time: '10:00',
      instant: '2099-04-01T14:00:00Z',
      reference: null,
      skipped: false,
      reason: null
    }
  ],
  products: [{ id: 'product-one', title: 'Example product' }],
  audience: { id: 'Engaged90', label: 'Engaged 90 days' },
  offer: null,
  warnings: []
}
const plan = {
  batches: [
    {
      plan: {
        start: '2099-04-01',
        end: '2099-04-01',
        slots: [
          {
            date: '2099-04-01',
            time: '10:00',
            format: 'text',
            angle: 'Introduce the product',
            emailType: 'launch',
            products: preview.products,
            offer: null,
            audience: preview.audience,
            why: 'Owner request',
            evidence: []
          }
        ],
        dropped: 0,
        brief: [],
        notes: [],
        source: { brief: 'code', planner: 'code', critic: 'skipped' }
      },
      pulse: {
        start: '2099-04-01',
        end: '2099-04-01',
        offers: [],
        leftOut: [],
        highlights: [],
        summary: 'Owner request',
        source: 'code',
        own: true
      },
      indexes: [0]
    }
  ]
}
await as('service_role')
await fail(
  'select public.submit_campaign_setup($1,$2,$3,1,$4)',
  [tenant, owner, id, { preview, plan }],
  'PT409'
)
const [{ result }] = await q(
  'select public.submit_campaign_setup($1,$2,$3,2,$4) as result',
  [tenant, owner, id, { preview, plan }]
)
ok(result.jobs.length === 1 && result.jobs[0].kind === 'email')
ok(
  JSON.stringify(
    (
      await q('select public.submit_campaign_setup($1,$2,$3,2,$4) as result', [
        tenant,
        owner,
        id,
        {}
      ])
    )[0].result
  ) === JSON.stringify(result)
)
await db.exec('reset role')
ok((await q('select count(*)::int as n from email_builds'))[0].n === 1)
ok((await q('select count(*)::int as n from strategy_runs'))[0].n === 1)
ok(
  (await q('select state from campaign_setups where id=$1', [id]))[0].state ===
    'submitted'
)
await as('authenticated')
await fail(
  'select public.archive_campaign_setup($1,$2,2)',
  [tenant, id],
  'PT409'
)
// A late malformed row rolls the preceding inserts back: no partial batch.
const [{ id: id2 }] = await q(
  'select public.save_campaign_setup($1,$2,null,0,$3) as id',
  [tenant, '00000000-0000-4000-8000-000000009002', input]
)
await as('service_role')
await fail(
  'select public.submit_campaign_setup($1,$2,$3,1,$4)',
  [
    tenant,
    owner,
    id2,
    {
      preview: {
        ...preview,
        messages: [
          ...preview.messages,
          { ...preview.messages[0], index: 1, channel: 'invalid' }
        ]
      },
      plan
    }
  ],
  '22023'
)
await db.exec('reset role')
ok((await q('select count(*)::int as n from email_builds'))[0].n === 1)
ok(
  (await q('select state from campaign_setups where id=$1', [id2]))[0].state ===
    'draft'
)
// Reference and SMS messages coexist without creating a fake scheduled send.
await as('authenticated')
const [{ id: id3 }] = await q(
  'select public.save_campaign_setup($1,$2,null,0,$3) as id',
  [tenant, '00000000-0000-4000-8000-000000009003', input]
)
const ref = '00000000-0000-4000-8000-000000009090'
await db.exec('reset role')
await q('insert into competitor_emails(id) values($1)', [ref])
await as('service_role')
const referenceMessages = [
  { ...preview.messages[0], reference: ref, channel: 'email_design' },
  { ...preview.messages[0], index: 1, channel: 'sms' }
]
const [{ result: referenceResult }] = await q(
  'select public.submit_campaign_setup($1,$2,$3,1,$4) as result',
  [
    tenant,
    owner,
    id3,
    {
      preview: { ...preview, messages: referenceMessages },
      plan: { batches: [] }
    }
  ]
)
ok(
  referenceResult.jobs.length === 1 &&
    referenceResult.jobs[0].kind === 'reference' &&
    referenceResult.plannedSms === 1
)
await db.exec('reset role')
const [referenceRow] = await q(
  'select * from reference_campaigns where id=$1',
  [referenceResult.jobs[0].id]
)
const [smsDraft] = await q(
  'select * from campaign_sms_drafts where setup_id=$1',
  [id3]
)
ok(
  smsDraft.position === 1 &&
    smsDraft.body === '' &&
    smsDraft.segment_id === null
)
await as('authenticated')
await q('select public.save_campaign_sms_draft($1,$2,1,$3,null)', [
  tenant,
  smsDraft.id,
  'Discover our collection.\nReply STOP to opt out.'
])
await fail(
  'select public.save_campaign_sms_draft($1,$2,1,$3,null)',
  [tenant, smsDraft.id, 'Stale replacement'],
  'PT409'
)
await as('authenticated', staff)
ok((await q('select * from campaign_sms_drafts')).length === 0)
await fail(
  'select public.save_campaign_sms_draft($1,$2,2,$3,null)',
  [tenant, smsDraft.id, 'Staff replacement'],
  '42501'
)
await as('authenticated', other)
ok((await q('select * from campaign_sms_drafts')).length === 0)
await fail(
  'select public.save_campaign_sms_draft($1,$2,2,$3,null)',
  [tenant, smsDraft.id, 'Foreign replacement'],
  '42501'
)
const beginSmsExport =
  'select public.begin_campaign_sms_klaviyo_draft($1,$2,$3,$4,$5) as accepted'
const finishSmsExport =
  'select public.finish_campaign_sms_klaviyo_draft($1,$2,$3,$4,$5,$6) as accepted'
const attempt = '00000000-0000-4000-8000-000000000024'
const exportArgs = [tenant, owner, smsDraft.id, 3, attempt]
await as('authenticated')
await q('select public.save_campaign_sms_draft($1,$2,2,$3,$4)', [
  tenant,
  smsDraft.id,
  'Discover our collection.',
  'OptedInSms01'
])
await fail(beginSmsExport, exportArgs, '42501')
await as('service_role')
await fail(beginSmsExport, [tenant, staff, smsDraft.id, 3, attempt], '42501')
ok(
  !(await q(beginSmsExport, [tenant, owner, smsDraft.id, 2, attempt]))[0]
    .accepted
)
ok((await q(beginSmsExport, exportArgs))[0].accepted)
ok(!(await q(beginSmsExport, exportArgs))[0].accepted)
await as('authenticated')
await fail(
  'select public.save_campaign_sms_draft($1,$2,3,$3,null)',
  [tenant, smsDraft.id, 'Changed during export'],
  'PT409'
)
await fail(finishSmsExport, [...exportArgs, 'Campaign01'], '42501')
await as('service_role')
ok(
  !(
    await q(finishSmsExport, [
      tenant,
      owner,
      smsDraft.id,
      3,
      owner,
      'WrongAttempt'
    ])
  )[0].accepted
)
ok((await q(finishSmsExport, [...exportArgs, 'Campaign01']))[0].accepted)
ok((await q(finishSmsExport, [...exportArgs, 'Campaign01']))[0].accepted)
ok(!(await q(finishSmsExport, [...exportArgs, 'ExtraCampaign']))[0].accepted)
ok(!(await q(finishSmsExport, [...exportArgs, null]))[0].accepted)
await as('authenticated')
ok(
  (
    await q('select klaviyo_campaign_id from campaign_sms_drafts where id=$1', [
      smsDraft.id
    ])
  )[0].klaviyo_campaign_id === 'Campaign01'
)
await as('service_role')
await q('select public.submit_campaign_setup($1,$2,$3,1,$4)', [
  tenant,
  owner,
  id3,
  {}
])
ok(
  (
    await q(
      'select count(*)::int as n from campaign_sms_drafts where setup_id=$1',
      [id3]
    )
  )[0].n === 1
)
await db.exec('reset role')
await as('service_role')
await fail(
  'select public.submit_campaign_setup($1,$2,$3,1,$4)',
  [
    tenant,
    owner,
    id2,
    {
      preview: {
        ...preview,
        messages: [
          { ...preview.messages[0], channel: 'sms' },
          { ...preview.messages[0], index: 1, channel: 'invalid' }
        ]
      },
      plan: { batches: [] }
    }
  ],
  '22023'
)
ok(
  (
    await q(
      'select count(*)::int as n from campaign_sms_drafts where setup_id=$1',
      [id2]
    )
  )[0].n === 0
)
await db.exec('reset role')
ok(referenceRow.checkpoint.setup.products[0].id === 'product-one')
ok(referenceRow.checkpoint.setup.audience.id === 'Engaged90')
ok(
  referenceRow.checkpoint.setup.date === '2099-04-01' &&
    referenceRow.send_at === null
)
await q("update reference_campaigns set state='failed' where id=$1", [
  referenceRow.id
])
await as('authenticated')
await q('select public.retry_reference_campaign($1,$2,1)', [
  tenant,
  referenceRow.id
])
await db.exec('reset role')
ok(
  (
    await q('select checkpoint from reference_campaigns where id=$1', [
      referenceRow.id
    ])
  )[0].checkpoint.setup.id === id3
)
await as('authenticated')
const [{ id: id4 }] = await q(
  'select public.save_campaign_setup($1,$2,null,0,$3) as id',
  [tenant, '00000000-0000-4000-8000-000000009004', input]
)
await db.exec('reset role')
await q("update tenants set timezone='UTC' where id=$1", [tenant])
await as('service_role')
await fail(
  'select public.submit_campaign_setup($1,$2,$3,1,$4)',
  [tenant, owner, id4, { preview, plan }],
  'PT409'
)
await db.exec('reset role')
await q("update tenants set timezone='America/New_York' where id=$1", [tenant])
await q(
  "update tenant_memberships set status='inactive' where tenant_id=$1 and profile_id=$2",
  [tenant, owner]
)
await as('service_role')
await fail(
  'select public.submit_campaign_setup($1,$2,$3,1,$4)',
  [tenant, owner, id4, { preview, plan }],
  '42501'
)
// Provider-confirmed pullback on the actual reference table.
await db.exec('reset role')
await q(
  "update tenant_memberships set status='active' where tenant_id=$1 and profile_id=$2",
  [tenant, owner]
)
const eventsDdl = await fs.readFile(
  root + '/supabase/migrations/20260914090143_reference_campaigns.sql',
  'utf8'
)
const eventsStart = eventsDdl.indexOf(
  'create table public.reference_campaign_events'
)
await db.exec(
  eventsDdl.slice(eventsStart, eventsDdl.indexOf('\n);', eventsStart) + 3)
)
await db.exec(
  await fs.readFile(
    root + '/supabase/migrations/20261216093949_campaign_pullback.sql',
    'utf8'
  )
)
await q(
  "update reference_campaigns set state='scheduled', checkpoint=checkpoint||$2::jsonb where id=$1",
  [
    referenceRow.id,
    { delivery: { campaignId: 'C01', messageId: 'M01' }, scheduleStarted: true }
  ]
)
await as('authenticated')
await fail(
  'select public.queue_reference_pullback($1,$2,2,false)',
  [tenant, referenceRow.id],
  '23514'
)
await fail(
  'select public.queue_reference_pullback($1,$2,1,true)',
  [tenant, referenceRow.id],
  'PT409'
)
await q('select public.queue_reference_pullback($1,$2,2,true)', [
  tenant,
  referenceRow.id
])
await q('select public.queue_reference_pullback($1,$2,2,true)', [
  tenant,
  referenceRow.id
])
await db.exec('reset role')
ok(
  (
    await q(
      "select count(*)::int as n from reference_campaign_events where detail->>'action'='pullback_requested'"
    )
  )[0].n === 1
)
await as('service_role')
const [claimed] = await q('select public.claim_reference_campaign($1) as c', [
  referenceRow.id
])
ok(claimed.c.state === 'pulling_back')
await fail(
  'select public.finish_reference_pullback($1,$2,$3,$4)',
  [referenceRow.id, claimed.c.lease_token, 'FOREIGN', 'M01'],
  'PT409'
)
await q('select public.finish_reference_pullback($1,$2,$3,$4)', [
  referenceRow.id,
  claimed.c.lease_token,
  'C01',
  'M01'
])
await db.exec('reset role')
const [pulled] = await q('select * from reference_campaigns where id=$1', [
  referenceRow.id
])
ok(pulled.state === 'ready' && pulled.revision === 3 && pulled.send_at === null)
ok(
  !pulled.checkpoint.scheduleStarted &&
    pulled.checkpoint.delivery.campaignId === 'C01' &&
    pulled.checkpoint.setup.id === id3
)
await as('authenticated')
await fail(
  'select public.queue_reference_pullback($1,$2,3,true)',
  [tenant, referenceRow.id],
  'PT409'
)
// General build delivery and mode controls.
await db.exec('reset role')
const pushDdl = await fs.readFile(
  root + '/supabase/migrations/20260914090060_klaviyo_draft_pushes.sql',
  'utf8'
)
const pushStart = pushDdl.indexOf('create table public.klaviyo_draft_pushes')
await db.exec(pushDdl.slice(pushStart, pushDdl.indexOf('\n);', pushStart) + 3))
await db.exec(
  "alter table public.email_builds add column step text not null default 'sections',add column progress jsonb not null default '{}';"
)
await db.exec(
  await fs.readFile(
    root + '/supabase/migrations/20261216093950_campaign_delivery_control.sql',
    'utf8'
  )
)
const [existingBuild] = await q('select * from email_builds limit 1')
const deliveryEmail = {
  sample: false,
  plannedSendAt: '2099-04-03T14:00:00Z',
  audienceId: 'Engaged90',
  subject: 'Example',
  html: '<p>Example</p>'
}
await q(
  "update email_builds set state='drafted',email=$2,klaviyo_campaign_id='C02' where id=$1",
  [existingBuild.id, deliveryEmail]
)
await q(
  "insert into klaviyo_draft_pushes(tenant_id,push_key,state,campaign_id,message_id,written,shown,designs) values($1,$2,'drafted','C02','M02','aaaaaaaaaaaaaaaa','V:T:aaaaaaaaaaaaaaaa','A')",
  [tenant, existingBuild.push_key]
)
const [freshBuild] = await q(
  'select updated_at from email_builds where id=$1',
  [existingBuild.id]
)
await as('authenticated')
await q("select public.set_campaign_mode($1,0,'manual',true)", [tenant])
await fail(
  "select public.set_campaign_mode($1,0,'autopilot',true)",
  [tenant],
  'PT409'
)
await q("select public.set_campaign_mode($1,1,'autopilot',true)", [tenant])
await as('authenticated', staff)
await fail(
  "select public.set_campaign_mode($1,2,'paused',true)",
  [tenant],
  '42501'
)
await as('service_role')
// AUTOPILOT-001: no draft goes out by itself before the owner called it final.
await fail(
  'select public.queue_build_delivery($1,$2,$3,$4,2)',
  [tenant, owner, existingBuild.id, freshBuild.updated_at],
  '23514'
)
await as('authenticated')
await q(
  "select public.answer_autopilot_draft($1,$2,'final','Launch',null,public.autopilot_draft_versions($1)->>$2::text)",
  [tenant, existingBuild.id]
)
await as('service_role')
const [{ id: deliveryId }] = await q(
  'select public.queue_build_delivery($1,$2,$3,$4,2) as id',
  [tenant, owner, existingBuild.id, freshBuild.updated_at]
)
const [{ j: deliveryClaim }] = await q(
  'select public.claim_build_delivery($1) as j',
  [deliveryId]
)
ok(deliveryClaim.mode_revision === 2)
await as('authenticated')
await q("select public.set_campaign_mode($1,2,'manual',true)", [tenant])
await as('service_role')
await fail(
  'select public.save_build_delivery($1,$2,$3)',
  [deliveryId, deliveryClaim.lease_token, { started: true }],
  'PT409'
)
await fail(
  'select public.queue_build_delivery($1,$2,$3,$4,2)',
  [tenant, owner, existingBuild.id, freshBuild.updated_at],
  'PT409'
)
await q('select public.save_build_delivery($1,$2,$3)', [
  deliveryId,
  deliveryClaim.lease_token,
  { state: 'blocked', release: true }
])
const [{ id: sameDelivery }] = await q(
  'select public.queue_build_delivery($1,$2,$3,$4) as id',
  [tenant, owner, existingBuild.id, freshBuild.updated_at]
)
ok(sameDelivery === deliveryId)
ok(
  (
    await q('select public.queue_build_delivery($1,$2,$3,$4) as id', [
      tenant,
      owner,
      existingBuild.id,
      freshBuild.updated_at
    ])
  )[0].id === deliveryId
)
await as('authenticated')
await q("select public.set_campaign_mode($1,3,'paused',true)", [tenant])
await as('service_role')
ok(
  (await q('select public.claim_build_delivery($1) as j', [deliveryId]))[0]
    .j === null
)
await as('authenticated')
await q("select public.set_campaign_mode($1,4,'manual',true)", [tenant])
await as('service_role')
const [{ j: manualClaim }] = await q(
  'select public.claim_build_delivery($1) as j',
  [deliveryId]
)
await q('select public.save_build_delivery($1,$2,$3)', [
  deliveryId,
  manualClaim.lease_token,
  { started: true, state: 'checking' }
])
await q('select public.save_build_delivery($1,$2,$3)', [
  deliveryId,
  manualClaim.lease_token,
  { state: 'scheduled', release: true }
])
await as('authenticated')
await q("select public.set_campaign_mode($1,5,'paused',true)", [tenant])
await as('service_role')
const [{ j: pullClaim }] = await q(
  'select public.claim_build_delivery($1) as j',
  [deliveryId]
)
ok(pullClaim.intent === 'pullback' && pullClaim.started === false)
await q('select public.save_build_delivery($1,$2,$3)', [
  deliveryId,
  pullClaim.lease_token,
  { state: 'ready', release: true }
])
await as('authenticated')
await q("select public.set_campaign_mode($1,6,'manual',true)", [tenant])
await as('service_role')
await q('select public.queue_build_delivery($1,$2,$3,$4)', [
  tenant,
  owner,
  existingBuild.id,
  freshBuild.updated_at
])
await db.exec('reset role')
await fail(
  "update reference_campaigns set state='pushing',send_at='2099-04-03T14:00:00Z' where id=$1",
  [referenceRow.id],
  '23514'
)
ok((await q('select count(*)::int as n from build_delivery_jobs'))[0].n === 1)
await as('authenticated')
await q("select public.set_campaign_mode($1,7,'autopilot',true)", [tenant])
await as('service_role')
await q('select public.queue_build_delivery($1,$2,$3,$4,8)', [
  tenant,
  owner,
  existingBuild.id,
  freshBuild.updated_at
])
const [{ candidates }] = await q(
  'select public.auto_build_candidates($1,$2,8) as candidates',
  [tenant, owner]
)
ok(!candidates.some((b) => b.id === existingBuild.id)) // Existing authorized schedule intent is excluded.
await db.exec('reset role')
await q(
  "update build_delivery_jobs set state='ready',started=true,mode_revision=7 where id=$1",
  [deliveryId]
)
await as('service_role')
const [{ candidates: resumed }] = await q(
  'select public.auto_build_candidates($1,$2,8) as candidates',
  [tenant, owner]
)
ok(resumed.some((b) => b.id === existingBuild.id))
await q('select public.defer_auto_build($1,$2,$3)', [
  tenant,
  existingBuild.id,
  freshBuild.updated_at
])
ok(
  (
    await q('select public.auto_build_candidates($1,$2,8) as candidates', [
      tenant,
      owner
    ])
  )[0].candidates.length === 0
)
await q('select public.touch_campaign_automation($1,8)', [tenant])
ok(
  (
    await q(
      "select swept_at>'-infinity'::timestamptz as yes from campaign_controls where tenant_id=$1",
      [tenant]
    )
  )[0].yes
)
console.log(
  `${checks} PostgreSQL setup/lifecycle assertions passed (PGlite, real prerequisite table DDL; Supabase hosted pgTAP still required).`
)
await db.close()
