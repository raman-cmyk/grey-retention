-- Per-workspace OAuth credentials stay in Vault. Only owners connect them.
create table public.klaviyo_mcp_connections (
 tenant_id uuid primary key references public.tenants(id) on delete cascade,
 secret_id uuid not null, account_id text not null, expires_at timestamptz not null,
 revision integer not null default 1, refresh_until timestamptz, updated_at timestamptz not null default now()
);
create table public.klaviyo_mcp_sessions (
 state_hash text primary key check(length(state_hash)=64), tenant_id uuid not null references public.tenants(id) on delete cascade,
 actor_id uuid not null references public.profiles(id), secret_id uuid not null,
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '10 minutes'
);
alter table public.klaviyo_mcp_connections enable row level security;
alter table public.klaviyo_mcp_sessions enable row level security;
revoke all on public.klaviyo_mcp_connections,public.klaviyo_mcp_sessions from public,anon,authenticated;
create function private.drop_mcp_secret() returns trigger language plpgsql security definer set search_path='' as $$
begin delete from vault.secrets where id=old.secret_id; return old; end $$;
create trigger delete_mcp_connection_secret before delete on public.klaviyo_mcp_connections for each row execute function private.drop_mcp_secret();
create trigger delete_mcp_session_secret before delete on public.klaviyo_mcp_sessions for each row execute function private.drop_mcp_secret();
revoke all on function private.drop_mcp_secret() from public,anon,authenticated;

create function public.begin_klaviyo_mcp_oauth(t uuid, actor uuid, state_hash text, payload jsonb)
 returns void language plpgsql security definer set search_path='' as $$
declare secret uuid;
begin
 perform private.require_service();
 if not exists(select 1 from public.tenant_memberships m where m.tenant_id=t and m.profile_id=actor and m.status='active' and m.role='owner')
 then raise exception 'Owner required' using errcode='42501'; end if;
 if length(state_hash)<>64 or octet_length(payload::text)>40000 then raise exception 'Invalid OAuth session' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('klaviyo-mcp:'||t::text,0));
 delete from public.klaviyo_mcp_sessions where expires_at<now();
 if (select count(*) from public.klaviyo_mcp_sessions s where s.tenant_id=t and s.created_at>now()-interval '10 minutes')>=3 then
  raise exception 'Wait before connecting again' using errcode='23514'; end if;
 select vault.create_secret(payload::text) into secret;
 insert into public.klaviyo_mcp_sessions(state_hash,tenant_id,actor_id,secret_id) values(state_hash,t,actor,secret);
end $$;

create function public.consume_klaviyo_mcp_oauth(t uuid, actor uuid, state_hash text)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.klaviyo_mcp_sessions; payload jsonb;
begin
 perform private.require_service();
 select * into s from public.klaviyo_mcp_sessions x where x.state_hash=consume_klaviyo_mcp_oauth.state_hash and x.tenant_id=t and x.actor_id=actor and x.expires_at>now()
 and exists(select 1 from public.tenant_memberships m where m.tenant_id=t and m.profile_id=actor and m.status='active' and m.role='owner') for update;
 if not found then return null; end if;
 select decrypted_secret::jsonb into payload from vault.decrypted_secrets where id=s.secret_id;
 delete from public.klaviyo_mcp_sessions gone where gone.state_hash=s.state_hash;
 return payload;
end $$;

create function public.save_klaviyo_mcp_connection(t uuid, actor uuid, account text, payload jsonb, expires timestamptz, expected integer default null)
 returns void language plpgsql security definer set search_path='' as $$
declare c public.klaviyo_mcp_connections; secret uuid;
begin
 perform private.require_service();
 if actor is not null and not exists(select 1 from public.tenant_memberships m where m.tenant_id=t and m.profile_id=actor and m.status='active' and m.role='owner')
 then raise exception 'Owner required' using errcode='42501'; end if;
 if not exists(select 1 from public.klaviyo_credentials k join public.workspace_connections w on w.tenant_id=k.tenant_id and w.provider='klaviyo'
 where k.tenant_id=t and k.klaviyo_account_id=account and k.status='active' and w.mode='live' and w.status='connected')
 then raise exception 'MCP must match the connected account' using errcode='42501'; end if;
 if octet_length(payload::text)>40000 or expires<=now() then raise exception 'Invalid connection' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('klaviyo-mcp:'||t::text,0));
 select * into c from public.klaviyo_mcp_connections where tenant_id=t for update;
 if expected is not null and (c.revision is null or c.revision<>expected) then raise exception 'Connection changed' using errcode='PT409'; end if;
 if c.secret_id is null then select vault.create_secret(payload::text) into secret;
 else secret:=c.secret_id; perform vault.update_secret(secret,payload::text); end if;
 insert into public.klaviyo_mcp_connections(tenant_id,secret_id,account_id,expires_at) values(t,secret,account,expires)
 on conflict(tenant_id) do update set secret_id=excluded.secret_id,account_id=excluded.account_id,expires_at=excluded.expires_at,
 revision=public.klaviyo_mcp_connections.revision+1,refresh_until=null,updated_at=now();
end $$;

create function public.read_klaviyo_mcp_connection(t uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.klaviyo_mcp_connections; payload jsonb;
begin
 perform private.require_service();
 select * into c from public.klaviyo_mcp_connections where tenant_id=t for update;
 if not found or not exists(select 1 from public.klaviyo_credentials k join public.workspace_connections w on w.tenant_id=k.tenant_id and w.provider='klaviyo'
 join public.tenants tn on tn.id=k.tenant_id and tn.status='active'
 where k.tenant_id=t and k.klaviyo_account_id=c.account_id and k.status='active' and w.mode='live' and w.status='connected') then return null; end if;
 if c.expires_at<now()+interval '60 seconds' then
  if c.refresh_until>now() then return null; end if;
  update public.klaviyo_mcp_connections set refresh_until=now()+interval '30 seconds' where tenant_id=t;
 end if;
 select decrypted_secret::jsonb into payload from vault.decrypted_secrets where id=c.secret_id;
 return jsonb_build_object('payload',payload,'account',c.account_id,'revision',c.revision,'refresh',c.expires_at<now()+interval '60 seconds');
end $$;

create function public.klaviyo_mcp_status(t uuid) returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
 return exists(select 1 from public.klaviyo_mcp_connections c join public.klaviyo_credentials k on k.tenant_id=c.tenant_id and k.klaviyo_account_id=c.account_id and k.status='active'
 join public.workspace_connections w on w.tenant_id=k.tenant_id and w.provider='klaviyo' and w.mode='live' and w.status='connected' where c.tenant_id=t);
end $$;
revoke all on function public.begin_klaviyo_mcp_oauth(uuid,uuid,text,jsonb),public.consume_klaviyo_mcp_oauth(uuid,uuid,text),
 public.save_klaviyo_mcp_connection(uuid,uuid,text,jsonb,timestamptz,integer),public.read_klaviyo_mcp_connection(uuid),public.klaviyo_mcp_status(uuid) from public,anon,authenticated;
grant execute on function public.begin_klaviyo_mcp_oauth(uuid,uuid,text,jsonb),public.consume_klaviyo_mcp_oauth(uuid,uuid,text),
 public.save_klaviyo_mcp_connection(uuid,uuid,text,jsonb,timestamptz,integer),public.read_klaviyo_mcp_connection(uuid) to service_role;
grant execute on function public.klaviyo_mcp_status(uuid) to authenticated;
