-- ADM-CONSOLE (owner request, 7 Dec 2026: "I cannot add another user;
-- build what a super admin of this kind of product should have"): the
-- platform admin's own commands for the admin team, stores, users across
-- stores and one log of every admin action.
--
-- * Admin team. A super admin invites an admin by email with a role
--   (super admin or admin). Email delivery is simulated, as for team
--   invites: the invite waits until someone with that verified email signs
--   in at the admin sign-in, which accepts it. A super admin changes an
--   admin's role or switches them off; nobody changes their own access,
--   and the last active super admin always stays.
-- * Stores. Every admin lists every store with its owner, members,
--   Klaviyo key state and last activity, opens one, creates one for a
--   customer (the owner is added at once when they already have an
--   account, otherwise invited as owner), renames it, sets its time zone
--   and pauses or reopens it. Nothing is deleted here.
-- * Users. Every admin finds anyone by email or name, sees their stores,
--   adds them to a store with a role (at once when they have an account,
--   otherwise an invite), changes a membership's role or switches it off,
--   and renews or cancels a store invite. A super admin switches a whole
--   account off or on. The last active owner of a store stays (the
--   existing trigger, answered 23514).
-- * Owner access is a super admin's: only a super admin adds, invites or
--   makes someone an owner. Nobody adds themselves to a store here (admins
--   never creatively approve). Someone is added at once only when their
--   email is confirmed and their account is on; otherwise they are invited.
--   Membership changes reach the store's own history through the existing
--   membership trigger, and invites write `invitation_simulated` as
--   `invite_team` does.
-- * One admin log. Every command here writes who did it, what, which
--   store and when. Only admins read it, through `admin_audit_log`.
-- * Tenant first: every store change locks the store's row before the
--   membership or invite rows. Business conflicts are PT409.
-- * The number is chosen at merge time (D24).

-- A store can now be created by an admin before its owner has an
-- account: the owner is invited, so an invite may carry the owner role.
-- `invite_team` still refuses an owner invite from a store's own team.
-- A trigger keeps the old rule for everyone else: only a platform admin
-- creates an owner invite, and only a platform admin or the store's
-- owner renews or cancels one (a store manager could otherwise cancel the
-- owner's invite through `revoke_team_invite`). System work with no
-- signed-in person (auth.uid() null) is left alone.
alter table public.tenant_invites drop constraint if exists tenant_invites_role_check;
create or replace function private.guard_owner_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.is_operator() then return new; end if;
  if tg_op = 'INSERT' and new.role = 'owner' then
    raise exception 'Owner invites are made by a platform admin' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (old.role = 'owner' or new.role = 'owner')
     and not private.is_active_member(old.tenant_id, array['owner']::public.tenant_role[])
     -- The invitee accepting it (accept_team_invite marks it accepted
     -- after adding them as owner) is covered by the owner check above;
     -- an invitee whose membership already existed is let through here.
     and not (new.accepted_at is not null and old.accepted_at is null
              and exists (select 1 from auth.users u where u.id = auth.uid() and lower(u.email) = old.email)) then
    raise exception 'Owner required for owner invites' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger tenant_invites_guard_owner before insert or update on public.tenant_invites
  for each row execute function private.guard_owner_invite();
revoke all on function private.guard_owner_invite() from public, anon, authenticated;

create table public.platform_admin_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  role public.platform_admin_role not null,
  invited_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (accepted_at is null or revoked_at is null)
);
create unique index platform_admin_invites_one_open on public.platform_admin_invites (email)
  where accepted_at is null and revoked_at is null;
alter table public.platform_admin_invites enable row level security;
revoke all on public.platform_admin_invites from public, anon, authenticated;

create table public.admin_audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (action ~ '^[a-z_]{3,60}$'),
  tenant_id uuid references public.tenants(id) on delete set null,
  target text check (char_length(target) <= 300),
  detail jsonb not null default '{}' check (pg_column_size(detail) <= 8192),
  created_at timestamptz not null default now()
);
create index admin_audit_events_recent on public.admin_audit_events (created_at desc, id desc);
create index admin_audit_events_tenant on public.admin_audit_events (tenant_id, created_at desc);
alter table public.admin_audit_events enable row level security;
revoke all on public.admin_audit_events from public, anon, authenticated;

create or replace function private.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_admins a join public.profiles p on p.id = a.profile_id
    where a.profile_id = auth.uid() and a.active and a.role = 'super_admin' and p.status = 'active');
$$;

create or replace function private.require_admin(super boolean default false) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_operator() then
    raise exception 'Platform admin required' using errcode = '42501';
  end if;
  if super and not private.is_super_admin() then
    raise exception 'Super admin required' using errcode = '42501';
  end if;
end $$;

create or replace function private.admin_log(action text, t uuid, target text, detail jsonb default '{}')
returns void language sql security definer set search_path = '' as $$
  insert into public.admin_audit_events (actor_id, action, tenant_id, target, detail)
  values (auth.uid(), action, t, left(target, 300), coalesce(detail, '{}'));
$$;

create or replace function private.valid_email(address text) returns boolean
language sql immutable set search_path = '' as $$
  select char_length(address) between 3 and 254
    and address ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+\.[^@[:space:][:cntrl:]]+$';
$$;

-- Whether someone (person) is a confirmed, active account to add at once.
create or replace function private.ready_account(address text) returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u join public.profiles p on p.id = u.id
  where lower(u.email) = address and u.email_confirmed_at is not null and p.status = 'active'
  limit 1;
$$;

revoke all on function private.ready_account(text) from public, anon, authenticated;
revoke all on function private.is_super_admin(), private.require_admin(boolean),
  private.admin_log(text, uuid, text, jsonb), private.valid_email(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- team

create or replace function public.admin_team() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'me', auth.uid(),
    'super', private.is_super_admin(),
    'admins', (select coalesce(jsonb_agg(jsonb_build_object(
        'profileId', a.profile_id, 'email', u.email, 'name', p.full_name,
        'role', a.role, 'active', a.active and p.status = 'active',
        'since', coalesce(a.accepted_at, a.created_at), 'lastSignIn', u.last_sign_in_at)
        order by a.role desc, lower(u.email)), '[]')
      from public.platform_admins a
      join public.profiles p on p.id = a.profile_id
      join auth.users u on u.id = a.profile_id),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'email', i.email, 'role', i.role, 'expiresAt', i.expires_at,
        'expired', i.expires_at <= now(), 'createdAt', i.created_at) order by i.created_at desc), '[]')
      from public.platform_admin_invites i
      where i.accepted_at is null and i.revoked_at is null));
end $$;

create or replace function public.invite_platform_admin(email text, role public.platform_admin_role)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  address text := lower(btrim(coalesce(invite_platform_admin.email, '')));
  id uuid;
begin
  perform private.require_admin(true);
  if not private.valid_email(address) or role is null then
    raise exception 'Valid email and role required' using errcode = '23514';
  end if;
  if exists (select 1 from public.platform_admins a join auth.users u on u.id = a.profile_id
             where lower(u.email) = address and a.active) then
    raise exception 'Already an admin' using errcode = 'PT409';
  end if;
  update public.platform_admin_invites i set revoked_at = now()
    where i.email = address and i.accepted_at is null and i.revoked_at is null and i.expires_at <= now();
  if exists (select 1 from public.platform_admin_invites i
             where i.email = address and i.accepted_at is null and i.revoked_at is null) then
    raise exception 'Already invited' using errcode = 'PT409';
  end if;
  begin
    insert into public.platform_admin_invites (email, role, invited_by)
      values (address, invite_platform_admin.role, auth.uid()) returning platform_admin_invites.id into id;
  exception when unique_violation then
    raise exception 'Already invited' using errcode = 'PT409';
  end;
  perform private.admin_log('admin_invited', null, address,
    jsonb_build_object('role', invite_platform_admin.role, 'emailDelivery', 'simulated'));
  return id;
end $$;

create or replace function public.revoke_platform_admin_invite(invite uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.platform_admin_invites;
begin
  perform private.require_admin(true);
  select * into i from public.platform_admin_invites where id = invite for update;
  if i.id is null then raise exception 'Invite unavailable' using errcode = 'PT409'; end if;
  if i.accepted_at is not null or i.revoked_at is not null then
    raise exception 'This invite was cancelled or accepted' using errcode = 'PT409';
  end if;
  update public.platform_admin_invites set revoked_at = now() where id = i.id;
  perform private.admin_log('admin_invite_cancelled', null, i.email, '{}');
end $$;

create or replace function public.change_platform_admin(
  profile uuid, role public.platform_admin_role, active boolean)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare a public.platform_admins; address text;
begin
  perform private.require_admin(true);
  if profile = auth.uid() then
    raise exception 'You cannot change your own access' using errcode = '42501';
  end if;
  if role is null or active is null then
    raise exception 'Role and state required' using errcode = '23514';
  end if;
  -- One super admin change at a time, so two can never switch each other off.
  perform pg_advisory_xact_lock(hashtext('platform_admins'));
  -- Checked again under the lock: another super admin may have just
  -- switched this caller off.
  perform private.require_admin(true);
  select * into a from public.platform_admins where profile_id = profile for update;
  if a.profile_id is null then raise exception 'Admin unavailable' using errcode = 'PT409'; end if;
  if a.role = 'super_admin' and a.active and (role <> 'super_admin' or not active)
     and not exists (select 1 from public.platform_admins o join public.profiles p on p.id = o.profile_id
                     where o.profile_id <> profile and o.role = 'super_admin' and o.active and p.status = 'active') then
    raise exception 'The last super admin must stay' using errcode = 'PT409';
  end if;
  update public.platform_admins set role = change_platform_admin.role, active = change_platform_admin.active
    where profile_id = profile;
  select email into address from auth.users where id = profile;
  -- An old invite must never undo this change when they next sign in.
  update public.platform_admin_invites i set revoked_at = now()
    where i.email = lower(address) and i.accepted_at is null and i.revoked_at is null;
  perform private.admin_log('admin_changed', null, address,
    jsonb_build_object('fromRole', a.role, 'toRole', role, 'fromActive', a.active, 'toActive', active));
end $$;

-- The admin sign-in calls this: an open invite for the signed-in,
-- verified email makes them an admin. Returns the role, or null.
create or replace function public.accept_platform_admin_invite()
returns public.platform_admin_role language plpgsql security definer set search_path = '' as $$
declare i public.platform_admin_invites;
begin
  if auth.uid() is null or not private.is_profile_active() then return null; end if;
  select inv.* into i from public.platform_admin_invites inv
    join auth.users u on u.id = auth.uid() and u.email_confirmed_at is not null and lower(u.email) = inv.email
    where inv.accepted_at is null and inv.revoked_at is null and inv.expires_at > now()
    for update of inv;
  if i.id is null then return null; end if;
  perform pg_advisory_xact_lock(hashtext('platform_admins'));
  -- Someone already active keeps their role: an invite never demotes.
  insert into public.platform_admins (profile_id, role, active, invited_at, accepted_at)
    values (auth.uid(), i.role, true, i.created_at, now())
    on conflict (profile_id) do update set
      role = case when public.platform_admins.active then public.platform_admins.role else excluded.role end,
      active = true, invited_at = excluded.invited_at, accepted_at = excluded.accepted_at;
  update public.platform_admin_invites set accepted_at = now() where id = i.id;
  perform private.admin_log('admin_invite_accepted', null, i.email, jsonb_build_object('role', i.role));
  return (select a.role from public.platform_admins a where a.profile_id = auth.uid());
end $$;

-- ---------------------------------------------------------------- log

create or replace function public.admin_audit_log(
  store uuid default null, before_id bigint default null, max_rows integer default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'at', e.created_at, 'action', e.action, 'actor', u.email,
      'storeId', e.tenant_id, 'store', t.name, 'target', e.target, 'detail', e.detail)
      order by e.id desc), '[]')
    from (select * from public.admin_audit_events x
          where (store is null or x.tenant_id = store)
            and (before_id is null or x.id < before_id)
          order by x.id desc limit least(greatest(coalesce(max_rows, 100), 1), 500)) e
    left join auth.users u on u.id = e.actor_id
    left join public.tenants t on t.id = e.tenant_id);
end $$;

-- ---------------------------------------------------------------- stores

create or replace function public.admin_stores() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'slug', t.slug, 'status', t.status, 'timezone', t.timezone,
      'onboarding', t.onboarding_state, 'createdAt', t.created_at,
      'owner', (select u.email from public.tenant_memberships m join auth.users u on u.id = m.profile_id
                where m.tenant_id = t.id and m.role = 'owner' and m.status = 'active'
                order by m.created_at limit 1),
      'ownerInvite', (select i.email from public.tenant_invites i
                where i.tenant_id = t.id and i.role = 'owner' and i.accepted_at is null
                  and i.revoked_at is null order by i.created_at desc limit 1),
      'members', (select count(*) from public.tenant_memberships m where m.tenant_id = t.id and m.status = 'active'),
      'invites', (select count(*) from public.tenant_invites i where i.tenant_id = t.id
                  and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()),
      'klaviyo', (select k.status from public.klaviyo_credentials k where k.tenant_id = t.id),
      'lastActivity', greatest(t.updated_at,
                  (select max(e.created_at) from public.workspace_events e where e.tenant_id = t.id)))
      order by lower(t.name)), '[]')
    from public.tenants t);
end $$;

create or replace function public.admin_store(store uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t public.tenants;
begin
  perform private.require_admin();
  select * into t from public.tenants where id = store;
  if t.id is null then raise exception 'Store unavailable' using errcode = 'PT409'; end if;
  return jsonb_build_object(
    'id', t.id, 'name', t.name, 'slug', t.slug, 'status', t.status, 'timezone', t.timezone,
    'onboarding', t.onboarding_state, 'createdAt', t.created_at, 'updatedAt', t.updated_at,
    'members', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'profileId', m.profile_id, 'email', u.email, 'name', p.full_name,
        'role', m.role, 'status', m.status, 'accountActive', p.status = 'active',
        'since', coalesce(m.accepted_at, m.created_at), 'lastSignIn', u.last_sign_in_at)
        order by m.role, lower(u.email)), '[]')
      from public.tenant_memberships m join public.profiles p on p.id = m.profile_id
      join auth.users u on u.id = m.profile_id where m.tenant_id = t.id),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'email', i.email, 'role', i.role, 'expiresAt', i.expires_at,
        'expired', i.expires_at <= now(), 'createdAt', i.created_at) order by i.created_at desc), '[]')
      from public.tenant_invites i where i.tenant_id = t.id and i.accepted_at is null and i.revoked_at is null),
    'klaviyo', (select jsonb_build_object('status', k.status, 'checkedAt', k.checked_at,
        'missingScopes', k.later_missing) from public.klaviyo_credentials k where k.tenant_id = t.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at, 'actor', u.email)
        order by e.created_at desc), '[]')
      from (select * from public.workspace_events w where w.tenant_id = t.id order by w.created_at desc limit 30) e
      left join auth.users u on u.id = e.actor_id));
end $$;

create or replace function public.admin_create_store(
  name text, slug text, timezone text, owner_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  t uuid;
  address text := lower(btrim(coalesce(owner_email, '')));
  owner uuid;
begin
  perform private.require_admin(true);
  if char_length(btrim(coalesce(name, ''))) not between 2 and 120
     or coalesce(slug, '') !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or char_length(slug) > 60
     or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = timezone)
     or not private.valid_email(address) then
    raise exception 'Valid store details required' using errcode = '23514';
  end if;
  if exists (select 1 from public.tenants x where x.slug = slug) then
    raise exception 'Store address taken' using errcode = 'PT409';
  end if;
  if address = (select lower(u.email) from auth.users u where u.id = auth.uid()) then
    raise exception 'You cannot add yourself to a store' using errcode = '42501';
  end if;
  begin
    insert into public.tenants (name, slug, timezone, onboarding_state)
      values (btrim(name), slug, timezone, 'in_progress') returning id into t;
  exception when unique_violation then
    raise exception 'Store address taken' using errcode = 'PT409';
  end;
  owner := private.ready_account(address);
  if owner is not null then
    insert into public.tenant_memberships (tenant_id, profile_id, role, status, invited_by, accepted_at)
      values (t, owner, 'owner', 'active', auth.uid(), now());
  else
    insert into public.tenant_invites (tenant_id, email, role, token_hash, expires_at, invited_by)
      values (t, address, 'owner',
        encode(extensions.digest(extensions.gen_random_bytes(32), 'sha512'), 'hex'),
        now() + interval '7 days', auth.uid());
    insert into public.workspace_events (tenant_id, actor_id, kind, detail)
      values (t, auth.uid(), 'invitation_simulated',
        jsonb_build_object('role', 'owner', 'emailDelivery', 'simulated', 'byPlatformAdmin', true));
  end if;
  perform private.admin_log('store_created', t, btrim(name),
    jsonb_build_object('owner', address, 'ownerAdded', owner is not null, 'emailDelivery', 'simulated'));
  return t;
end $$;

create or replace function public.admin_update_store(
  store uuid, name text, timezone text, status public.tenant_status)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare prev public.tenants;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(name, ''))) not between 2 and 120 or status is null
     or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = timezone) then
    raise exception 'Valid store details required' using errcode = '23514';
  end if;
  select * into prev from public.tenants where id = store for update;
  if prev.id is null then raise exception 'Store unavailable' using errcode = 'PT409'; end if;
  update public.tenants set name = btrim(admin_update_store.name), timezone = admin_update_store.timezone,
    status = admin_update_store.status where id = store;
  perform private.admin_log(
    case when prev.status <> status then case status when 'paused' then 'store_paused' else 'store_reopened' end
         else 'store_updated' end,
    store, btrim(name),
    jsonb_strip_nulls(jsonb_build_object(
      'fromName', nullif(prev.name, btrim(name)), 'fromTimezone', nullif(prev.timezone, timezone),
      'toTimezone', case when prev.timezone <> timezone then timezone end)));
end $$;

-- ---------------------------------------------------------------- users

create or replace function public.admin_users(search text default '', max_rows integer default 200)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(search, '')));
begin
  perform private.require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'email', u.email, 'name', p.full_name, 'status', p.status,
      'verified', u.email_confirmed_at is not null, 'createdAt', u.created_at,
      'lastSignIn', u.last_sign_in_at,
      'admin', (select a.role from public.platform_admins a where a.profile_id = p.id and a.active),
      'stores', (select coalesce(jsonb_agg(jsonb_build_object(
          'membershipId', m.id, 'storeId', m.tenant_id, 'store', t.name, 'role', m.role, 'status', m.status)
          order by lower(t.name)), '[]')
        from public.tenant_memberships m join public.tenants t on t.id = m.tenant_id where m.profile_id = p.id))
      order by u.created_at desc), '[]')
    from (select pp.id from public.profiles pp join auth.users uu on uu.id = pp.id
          where q = '' or strpos(lower(uu.email), q) > 0 or strpos(lower(pp.full_name), q) > 0
          order by uu.created_at desc limit least(greatest(coalesce(max_rows, 200), 1), 500)) s
    join public.profiles p on p.id = s.id join auth.users u on u.id = s.id);
end $$;

-- Adds someone to a store: at once when they have an account (an
-- inactive membership is switched back on with the new role), otherwise
-- an invite for 7 days. Returns 'added' or 'invited'.
create or replace function public.admin_add_member(store uuid, email text, role public.tenant_role)
returns text language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  address text := lower(btrim(coalesce(email, '')));
  person uuid;
  m public.tenant_memberships;
  store_name text;
begin
  perform private.require_admin(role = 'owner');
  if not private.valid_email(address) or role is null then
    raise exception 'Valid email and role required' using errcode = '23514';
  end if;
  if address = (select lower(u.email) from auth.users u where u.id = auth.uid()) then
    raise exception 'You cannot add yourself to a store' using errcode = '42501';
  end if;
  select name into store_name from public.tenants where id = store for update;
  if store_name is null then raise exception 'Store unavailable' using errcode = 'PT409'; end if;
  person := private.ready_account(address);
  if person is not null then
    select * into m from public.tenant_memberships where tenant_id = store and profile_id = person for update;
    if m.id is not null and m.status = 'active' then
      raise exception 'Already a member' using errcode = 'PT409';
    end if;
    insert into public.tenant_memberships (tenant_id, profile_id, role, status, invited_by, accepted_at)
      values (store, person, role, 'active', auth.uid(), now())
      on conflict (tenant_id, profile_id) do update set role = excluded.role, status = 'active',
        accepted_at = now();
    update public.tenant_invites i set revoked_at = now()
      where i.tenant_id = store and i.email = address and i.accepted_at is null and i.revoked_at is null;
    perform private.admin_log('member_added', store, address, jsonb_build_object('role', role));
    return 'added';
  end if;
  update public.tenant_invites i set revoked_at = now()
    where i.tenant_id = store and i.email = address and i.accepted_at is null
      and i.revoked_at is null and i.expires_at <= now();
  if exists (select 1 from public.tenant_invites i where i.tenant_id = store and i.email = address
             and i.accepted_at is null and i.revoked_at is null) then
    raise exception 'Already invited' using errcode = 'PT409';
  end if;
  if exists (select 1 from public.tenant_memberships m join auth.users u on u.id = m.profile_id
             where m.tenant_id = store and m.status = 'active' and lower(u.email) = address) then
    raise exception 'Already a member' using errcode = 'PT409';
  end if;
  insert into public.tenant_invites (tenant_id, email, role, token_hash, expires_at, invited_by)
    values (store, address, role,
      encode(extensions.digest(extensions.gen_random_bytes(32), 'sha512'), 'hex'),
      now() + interval '7 days', auth.uid());
  insert into public.workspace_events (tenant_id, actor_id, kind, detail)
    values (store, auth.uid(), 'invitation_simulated',
      jsonb_build_object('role', role, 'emailDelivery', 'simulated', 'byPlatformAdmin', true));
  perform private.admin_log('member_invited', store, address,
    jsonb_build_object('role', role, 'emailDelivery', 'simulated'));
  return 'invited';
end $$;

create or replace function public.admin_change_member(
  membership uuid, role public.tenant_role, status public.membership_status)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare store uuid; m public.tenant_memberships; address text;
begin
  perform private.require_admin();
  if role is null or status is null or status = 'invited' then
    raise exception 'Role and state required' using errcode = '23514';
  end if;
  select tenant_id into store from public.tenant_memberships where id = membership;
  if store is null then raise exception 'Member unavailable' using errcode = 'PT409'; end if;
  perform 1 from public.tenants where id = store for update;
  select * into m from public.tenant_memberships where id = membership and tenant_id = store for update;
  if m.id is null then raise exception 'Member unavailable' using errcode = 'PT409'; end if;
  if m.profile_id = auth.uid() then
    raise exception 'You cannot change your own access' using errcode = '42501';
  end if;
  if (m.role = 'owner' or role = 'owner') and not private.is_super_admin() then
    raise exception 'Super admin required' using errcode = '42501';
  end if;
  begin
    update public.tenant_memberships set role = admin_change_member.role, status = admin_change_member.status,
      accepted_at = coalesce(accepted_at, case when admin_change_member.status = 'active' then now() end)
      where id = m.id;
  exception when check_violation then
    raise exception 'Every store needs an active owner' using errcode = 'PT409';
  end;
  select email into address from auth.users where id = m.profile_id;
  perform private.admin_log('member_changed', store, address,
    jsonb_build_object('fromRole', m.role, 'toRole', role, 'fromStatus', m.status, 'toStatus', status));
end $$;

create or replace function public.admin_change_invite(invite uuid, renew boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare store uuid; i public.tenant_invites;
begin
  perform private.require_admin();
  if renew is null then raise exception 'Renew or cancel required' using errcode = '23514'; end if;
  select tenant_id into store from public.tenant_invites where id = invite;
  if store is null then raise exception 'Invite unavailable' using errcode = 'PT409'; end if;
  perform 1 from public.tenants where id = store for update;
  select * into i from public.tenant_invites where id = invite for update;
  if i.accepted_at is not null or i.revoked_at is not null then
    raise exception 'This invite was cancelled or accepted' using errcode = 'PT409';
  end if;
  if i.role = 'owner' and not private.is_super_admin() then
    raise exception 'Super admin required' using errcode = '42501';
  end if;
  if renew and exists (select 1 from public.tenant_memberships m join auth.users u on u.id = m.profile_id
                       where m.tenant_id = store and m.status = 'active' and lower(u.email) = i.email) then
    raise exception 'Already a member' using errcode = 'PT409';
  end if;
  if renew then
    update public.tenant_invites set expires_at = now() + interval '7 days',
      token_hash = encode(extensions.digest(extensions.gen_random_bytes(32), 'sha512'), 'hex')
      where id = i.id;
  else
    update public.tenant_invites set revoked_at = now() where id = i.id;
  end if;
  perform private.admin_log(case when renew then 'invite_renewed' else 'invite_cancelled' end,
    store, i.email, jsonb_build_object('role', i.role));
end $$;

create or replace function public.admin_set_user_status(person uuid, status public.profile_status)
returns void language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare prev public.profile_status; address text;
begin
  perform private.require_admin(true);
  if person = auth.uid() then
    raise exception 'You cannot change your own access' using errcode = '42501';
  end if;
  if status is null then raise exception 'State required' using errcode = '23514'; end if;
  perform pg_advisory_xact_lock(hashtext('platform_admins'));
  perform private.require_admin(true);
  select p.status into prev from public.profiles p where p.id = person for update;
  if prev is null then raise exception 'Person unavailable' using errcode = 'PT409'; end if;
  if status = 'inactive' and exists (select 1 from public.platform_admins a where a.profile_id = person
       and a.active and a.role = 'super_admin')
     and not exists (select 1 from public.platform_admins o join public.profiles p on p.id = o.profile_id
       where o.profile_id <> person and o.role = 'super_admin' and o.active and p.status = 'active') then
    raise exception 'The last super admin must stay' using errcode = 'PT409';
  end if;
  -- Switching off a store's only working owner would leave it with nobody
  -- to run it: add another owner first.
  if status = 'inactive' and exists (
       select 1 from public.tenant_memberships m
       where m.profile_id = person and m.role = 'owner' and m.status = 'active'
         and not exists (select 1 from public.tenant_memberships o join public.profiles op on op.id = o.profile_id
                         where o.tenant_id = m.tenant_id and o.profile_id <> person and o.role = 'owner'
                           and o.status = 'active' and op.status = 'active')) then
    raise exception 'Only owner of a store' using errcode = 'PT409';
  end if;
  update public.profiles set status = admin_set_user_status.status where id = person;
  select email into address from auth.users where id = person;
  perform private.admin_log(case status when 'inactive' then 'user_switched_off' else 'user_switched_on' end,
    null, address, jsonb_build_object('from', prev));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_team()',
    'public.invite_platform_admin(text, public.platform_admin_role)',
    'public.revoke_platform_admin_invite(uuid)',
    'public.change_platform_admin(uuid, public.platform_admin_role, boolean)',
    'public.accept_platform_admin_invite()',
    'public.admin_audit_log(uuid, bigint, integer)',
    'public.admin_stores()',
    'public.admin_store(uuid)',
    'public.admin_create_store(text, text, text, text)',
    'public.admin_update_store(uuid, text, text, public.tenant_status)',
    'public.admin_users(text, integer)',
    'public.admin_add_member(uuid, text, public.tenant_role)',
    'public.admin_change_member(uuid, public.tenant_role, public.membership_status)',
    'public.admin_change_invite(uuid, boolean)',
    'public.admin_set_user_status(uuid, public.profile_status)'
  ] loop
    execute 'revoke all on function ' || f || ' from public, anon, service_role';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
