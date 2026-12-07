-- GROS-CONN-001: independent MCP management; disconnect invalidates in-flight OAuth.
create table public.klaviyo_mcp_authorization_state (
 tenant_id uuid primary key references public.tenants(id) on delete cascade,
 generation uuid not null default gen_random_uuid()
);
alter table public.klaviyo_mcp_authorization_state enable row level security;
revoke all on public.klaviyo_mcp_authorization_state from public,anon,authenticated,service_role;
-- Preserve any existing authorization while binding future refreshes to it.
insert into public.klaviyo_mcp_authorization_state(tenant_id) select tenant_id from public.klaviyo_mcp_connections on conflict do nothing;
do $$ declare c record; begin
 for c in select k.secret_id,v.decrypted_secret,a.generation from public.klaviyo_mcp_connections k
 join public.klaviyo_mcp_authorization_state a on a.tenant_id=k.tenant_id join vault.decrypted_secrets v on v.id=k.secret_id loop
  perform vault.update_secret(c.secret_id,(c.decrypted_secret::jsonb||jsonb_build_object('generation',c.generation))::text);
 end loop;
end $$;

create or replace function public.begin_klaviyo_mcp_oauth(t uuid, actor uuid, state_hash text, payload jsonb)
 returns void language plpgsql security definer set search_path='' as $$
declare secret uuid; generation uuid;
begin
 perform private.require_service();
 if not exists(select 1 from public.tenant_memberships m where m.tenant_id=t and m.profile_id=actor and m.status='active' and m.role='owner')
 then raise exception 'Owner required' using errcode='42501'; end if;
 if length(state_hash)<>64 or octet_length(payload::text)>40000 then raise exception 'Invalid OAuth session' using errcode='23514'; end if;
 perform pg_advisory_xact_lock(hashtextextended('klaviyo-mcp:'||t::text,0));
 insert into public.klaviyo_mcp_authorization_state(tenant_id) values(t) on conflict do nothing;
 select a.generation into generation from public.klaviyo_mcp_authorization_state a where a.tenant_id=t;
 payload:=payload||jsonb_build_object('generation',generation);
 delete from public.klaviyo_mcp_sessions where expires_at<now();
 if (select count(*) from public.klaviyo_mcp_sessions s where s.tenant_id=t and s.created_at>now()-interval '10 minutes')>=3 then
  raise exception 'Wait before connecting again' using errcode='23514'; end if;
 select vault.create_secret(payload::text) into secret;
 insert into public.klaviyo_mcp_sessions(state_hash,tenant_id,actor_id,secret_id) values(state_hash,t,actor,secret);
end $$;

create or replace function public.save_klaviyo_mcp_connection(t uuid, actor uuid, account text, payload jsonb, expires timestamptz, expected integer default null)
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
 if not exists(select 1 from public.klaviyo_mcp_authorization_state a where a.tenant_id=t and a.generation::text=payload->>'generation') then
  raise exception 'Authorization expired; reconnect MCP' using errcode='42501'; end if;
 if actor is null and expected is null then raise exception 'Refresh revision required' using errcode='42501'; end if;
 select * into c from public.klaviyo_mcp_connections where tenant_id=t for update;
 if expected is not null and (c.revision is null or c.revision<>expected) then raise exception 'Connection changed' using errcode='PT409'; end if;
 if c.secret_id is null then select vault.create_secret(payload::text) into secret;
 else secret:=c.secret_id; perform vault.update_secret(secret,payload::text); end if;
 insert into public.klaviyo_mcp_connections(tenant_id,secret_id,account_id,expires_at) values(t,secret,account,expires)
 on conflict(tenant_id) do update set secret_id=excluded.secret_id,account_id=excluded.account_id,expires_at=excluded.expires_at,
 revision=public.klaviyo_mcp_connections.revision+1,refresh_until=null,updated_at=now();
end $$;


create function public.disconnect_klaviyo_mcp(t uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform private.require_member(t,true);
 perform pg_advisory_xact_lock(hashtextextended('klaviyo-mcp:'||t::text,0));
 insert into public.klaviyo_mcp_authorization_state(tenant_id) values(t)
 on conflict(tenant_id) do update set generation=gen_random_uuid();
 delete from public.klaviyo_mcp_sessions where tenant_id=t;
 delete from public.klaviyo_mcp_connections where tenant_id=t;
end $$;
revoke all on function public.disconnect_klaviyo_mcp(uuid) from public,anon,authenticated;
grant execute on function public.disconnect_klaviyo_mcp(uuid) to authenticated;

create function public.klaviyo_mcp_connection_status(t uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c public.klaviyo_mcp_connections; matched boolean;
begin
 if not private.is_active_member(t) then raise exception 'Access denied' using errcode='42501'; end if;
 select * into c from public.klaviyo_mcp_connections where tenant_id=t;
 if not found then return jsonb_build_object('configured',false,'matched',false,'authorizedAt',null,'expiresAt',null); end if;
 select exists(select 1 from public.klaviyo_credentials k join public.workspace_connections w on w.tenant_id=k.tenant_id and w.provider='klaviyo'
 where k.tenant_id=t and k.klaviyo_account_id=c.account_id and k.status='active' and w.mode='live' and w.status='connected') into matched;
 return jsonb_build_object('configured',true,'matched',matched,'authorizedAt',c.updated_at,'expiresAt',c.expires_at);
end $$;
revoke all on function public.klaviyo_mcp_connection_status(uuid) from public,anon,authenticated;
grant execute on function public.klaviyo_mcp_connection_status(uuid) to authenticated;
