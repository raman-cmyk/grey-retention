-- POP-002: save + library publication is atomic. The existing commands
-- retain their operator checks and validation; a refused publish rolls back
-- its saved version too. No storefront popup is published by this command.
create function public.save_popup_template_to_library(template uuid, meta jsonb, source_html text, source_css text,
  schema jsonb, compiled jsonb, compiler_version integer, issues jsonb, note text default '')
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare saved jsonb;
begin
  saved := public.save_popup_template(template, meta, source_html, source_css, schema, compiled, compiler_version, issues, note);
  perform public.set_popup_template_status((saved->>'id')::uuid, 'publish', (saved->>'version')::integer);
  return saved;
end $$;
revoke all on function public.save_popup_template_to_library(uuid,jsonb,text,text,jsonb,jsonb,integer,jsonb,text) from public, anon, service_role;
grant execute on function public.save_popup_template_to_library(uuid,jsonb,text,text,jsonb,jsonb,integer,jsonb,text) to authenticated;

-- Pin the version the owner selected. Hold the template lock until creation
-- ends, so an admin cannot swap the published version between the check
-- and the underlying create command. Lock order remains tenant, template.
create function public.create_brand_popup_from_version(t uuid, template uuid, name text, content jsonb, expected_version integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare tp public.popup_templates;
begin
  perform private.require_popup_editor(t);
  select * into tp from public.popup_templates where id = template for share;
  if not found or tp.status <> 'published' or tp.published_version is distinct from expected_version then
    raise exception 'This popup design changed. Reload the library and choose it again.' using errcode = 'PT409';
  end if;
  return public.create_brand_popup(t, template, name, content);
end $$;
revoke all on function public.create_brand_popup_from_version(uuid,uuid,text,jsonb,integer) from public, anon, service_role;
grant execute on function public.create_brand_popup_from_version(uuid,uuid,text,jsonb,integer) to authenticated;
