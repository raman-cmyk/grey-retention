-- POP-001: a brand popup pushed into the brand's Klaviyo account as a
-- sign-up form (owner's ask, 7 Dec 2026: "push the popup on Klaviyo and
-- turn it live from here"). GROS remembers the form Klaviyo gave back and
-- what the last push did, so the owner's page can say Live, Off, held or
-- failed truthfully. Provisional number (D24): renamed at merge to follow
-- the newest on main.

alter table public.brand_popups
  add column klaviyo_form_id text check (klaviyo_form_id is null or klaviyo_form_id ~ '^[A-Za-z0-9]{1,32}$'),
  add column klaviyo_state text not null default 'none' check (klaviyo_state in ('none', 'live', 'off', 'held', 'failed')),
  add column klaviyo_note text check (klaviyo_note is null or length(klaviyo_note) <= 400),
  add column klaviyo_synced_at timestamptz;

comment on column public.brand_popups.klaviyo_form_id is 'The Klaviyo form this popup became; null until the first push succeeds.';
comment on column public.brand_popups.klaviyo_state is 'What the last push did: live (published in Klaviyo), off (unpublished), held (lock, sample mode or not connected), failed (Klaviyo refused).';

-- Records a push's outcome. Owner or admin of the workspace, like every
-- popup change; the server calls it right after talking to Klaviyo.
create function public.set_popup_klaviyo_form(t uuid, popup uuid, form_id text, state text, note text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.brand_popups;
begin
  perform private.require_popup_editor(t);
  select * into p from public.brand_popups where tenant_id = t and id = popup for update;
  if not found then raise exception 'Popup not found' using errcode = 'P0002'; end if;
  if state not in ('none', 'live', 'off', 'held', 'failed') then raise exception 'Unknown state' using errcode = '22023'; end if;
  update public.brand_popups
    set klaviyo_form_id = coalesce(form_id, klaviyo_form_id),
        klaviyo_state = state,
        klaviyo_note = left(note, 400),
        klaviyo_synced_at = now(),
        updated_at = now()
    where id = p.id;
end $$;

revoke all on function public.set_popup_klaviyo_form(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.set_popup_klaviyo_form(uuid, uuid, text, text, text) to authenticated;
