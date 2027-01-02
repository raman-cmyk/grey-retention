// Isolated Postgres smoke check. Install PGlite outside the application and set
// PGLITE_MODULE to its entry point. Full Supabase pgTAP remains a release check.
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
const { PGlite } = await import(
  process.env.PGLITE_MODULE ?? '@electric-sql/pglite'
)
const db = new PGlite()
const source = (name) =>
  fs.readFile(
    new URL(`../supabase/migrations/${name}`, import.meta.url),
    'utf8'
  )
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
const commands = await source('20260914090011_integrated_acceptance.sql')
await db.exec(
  commands.slice(
    0,
    commands.indexOf('create or replace function private.worker_access')
  )
)
for (const [file, table] of [
  ['20260914090056_strategy_runs.sql', 'strategy_runs'],
  ['20260914090058_email_builds.sql', 'email_builds'],
  ['20260914090143_reference_campaigns.sql', 'reference_campaigns'],
  ['20261218092027_client_claude_email_engine.sql', 'client_design_jobs'],
  ['20261218092027_client_claude_email_engine.sql', 'client_design_events']
]) {
  const sql = await source(file)
  const start = sql.indexOf('create table public.' + table)
  await db.exec(sql.slice(start, sql.indexOf('\n);', start) + 3))
}
await db.exec(
  "alter table public.email_builds add column mode text not null default 'scratch';"
)
await db.exec(await source('20261216093948_campaign_setups.sql'))
await db.exec(await source('20261231220000_campaign_setup_longer_brief.sql'))
const connector = await source('20261218092027_client_claude_email_engine.sql')
const park = connector.indexOf('create function private.park_client_design')
await db.exec(
  connector.slice(
    park,
    connector.indexOf('revoke all on function private.park_client_design', park)
  )
)
const submit = connector.indexOf(
  'create function public.submit_client_design_setup'
)
await db.exec(connector.slice(submit, connector.indexOf('-- OAuth', submit)))
await db.exec(await source('20270102000300_campaign_creation_resume.sql'))
const tenant = '00000000-0000-4000-8000-000000000101',
  owner = '00000000-0000-4000-8000-000000000001',
  staff = '00000000-0000-4000-8000-000000000002',
  foreign = '00000000-0000-4000-8000-000000000102',
  reference = '00000000-0000-4000-8000-000000000201'
await db.query(
  "insert into tenants values ($1,'America/New_York','active'),($2,'UTC','active')",
  [tenant, foreign]
)
await db.query('insert into profiles(id) values($1),($2)', [owner, staff])
await db.query(
  "insert into tenant_memberships values($1,$2,'owner','active'),($1,$3,'staff','active')",
  [tenant, owner, staff]
)
await db.query('insert into competitor_emails(id) values($1)', [reference])
await db.exec(
  `set request.jwt.claim.sub='${owner}'; set request.jwt.claim.role='authenticated'; set role authenticated;`
)
const input = {
  mode: 'single',
  title: 'Winter education',
  brief: 'Educate prior buyers. Exclude orders within seven days.',
  date: '2099-01-12',
  time: '10:00',
  channel: 'email_design',
  playbook: null,
  intensity: 'balanced',
  productIds: ['balm'],
  audience: 'PriorBuyersWithoutRecentOrders',
  offerCode: null,
  reference,
  references: {},
  skipped: [],
  conversation: { autoBuild: true }
}
const setup = (
  await db.query('select save_campaign_setup($1,$2,null,0,$3::jsonb) id', [
    tenant,
    reference,
    JSON.stringify(input)
  ])
).rows[0].id
await db.exec("reset role; set request.jwt.claim.role='service_role';")
const prepared = {
  preview: {
    timezone: 'America/New_York',
    products: [{ id: 'balm', title: 'Winter balm' }],
    audience: {
      id: input.audience,
      label: 'Prior buyers, excluding seven days'
    },
    offer: null,
    messages: [
      {
        index: 0,
        title: input.title,
        goal: input.brief,
        date: input.date,
        time: input.time,
        instant: '2099-01-12T15:00:00Z',
        channel: 'email_design',
        reference,
        skipped: false
      }
    ]
  },
  plan: { batches: [] }
}
const build = async () =>
  (
    await db.query(
      'select submit_client_design_setup($1,$2,$3,1,$4::jsonb) result',
      [tenant, owner, setup, JSON.stringify(prepared)]
    )
  ).rows[0].result
const result = await build(),
  campaign = result.jobs[0].id
assert.deepEqual(await build(), result)
assert.equal(
  (await db.query('select count(*)::int n from client_design_jobs')).rows[0].n,
  1
)
const job = (
  await db.query('select *,build_by<=now() immediate from client_design_jobs')
).rows[0]
assert.equal(job.immediate, true)
assert.equal(new Date(job.send_at).toISOString(), '2099-01-12T15:00:00.000Z')
await db.query(
  "update reference_campaigns set state='failed',draft=$2::jsonb where id=$1",
  [
    campaign,
    JSON.stringify({ subject: 'Saved subject', html: '<p>Saved email</p>' })
  ]
)
await db.query(
  "update client_design_jobs set status='needs_you',attempts=3,try_count=3 where campaign_id=$1",
  [campaign]
)
const before = (
  await db.query('select * from reference_campaigns where id=$1', [campaign])
).rows[0]
await db.exec(
  `set request.jwt.claim.role='authenticated'; set role authenticated;`
)
const retry = (t = tenant, revision = before.revision) =>
  db.query('select retry_client_design_campaign($1,$2,$3)', [
    t,
    campaign,
    revision
  ])
await assert.rejects(retry(foreign), (e) => e.code === '42501')
await assert.rejects(
  retry(tenant, before.revision + 1),
  (e) => e.code === 'PT409'
)
await db.exec(`set request.jwt.claim.sub='${staff}';`)
await assert.rejects(retry(), (e) => e.code === '42501')
await db.exec(`set request.jwt.claim.sub='${owner}';`)
await retry()
await assert.rejects(retry(), (e) => e.code === 'PT409')
await db.exec('reset role;')
const after = (
  await db.query('select * from reference_campaigns where id=$1', [campaign])
).rows[0]
assert.equal(after.state, 'generating')
assert.equal(after.revision, before.revision + 1)
assert.deepEqual(after.checkpoint, before.checkpoint)
assert.deepEqual(after.draft, before.draft)
assert.equal(
  (await db.query('select count(*)::int n from client_design_jobs')).rows[0].n,
  1
)
for (const guard of [
  { delivery: {} },
  { scheduleStarted: true },
  { pullbackStarted: true },
  { ownerAccepted: true }
]) {
  await db.query(
    "update reference_campaigns set state='failed',checkpoint=$2::jsonb where id=$1",
    [campaign, JSON.stringify({ ...before.checkpoint, ...guard })]
  )
  await db.exec('set role authenticated;')
  await assert.rejects(retry(tenant, after.revision), (e) => e.code === 'PT409')
  await db.exec('reset role;')
}
await db.query(
  "update reference_campaigns set state='failed',checkpoint=$2::jsonb where id=$1",
  [campaign, JSON.stringify(before.checkpoint)]
)
await db.query(
  "update client_design_jobs set status='claimed',lease=$2,lease_until=now()+interval '1 hour' where campaign_id=$1",
  [campaign, reference]
)
await db.exec('set role authenticated;')
await assert.rejects(retry(tenant, after.revision), (e) => e.code === 'PT409')
await db.exec('reset role;')
assert.equal(
  (
    await db.query(
      "select has_function_privilege('anon','public.retry_client_design_campaign(uuid,uuid,integer)','execute') allowed"
    )
  ).rows[0].allowed,
  false
)
console.log(
  'Campaign session SQL checks passed: immediate queue, timezone, idempotency, retained draft/brief, ownership, stale revisions, active leases and delivery guards.'
)
await db.close()
