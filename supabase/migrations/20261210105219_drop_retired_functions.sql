-- Cleanup F (4 Dec 2026): drop the database functions that only the deleted
-- code called: the old sample-data pipeline (fixture jobs, renders,
-- delivery packages, optimizer and result fixtures), the designer workspace
-- and its design reviews (D3), and the design studio's section renders and
-- email views (D28). No app code and no remaining database function calls
-- them. Tables stay (D3: no destructive migrations without the owner's OK).
-- Every overload of each name is dropped, without cascade: a policy, trigger
-- or default that still used one would stop this migration.
do $$
declare
  fn regprocedure;
  dropped integer := 0;
begin
  for fn in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = any (array[
        'add_campaign_note',
        'assign_campaign',
        'assignable_designers',
        'assignment_brief',
        'claim_studio_build',
        'create_delivery_package',
        'design_escalation_operations',
        'design_operations',
        'enqueue_onboarding_job',
        'escalate_design',
        'fail_email_render',
        'fail_section_render',
        'finish_delivery_job',
        'finish_onboarding_job',
        'finish_optimizer_job',
        'finish_plan_job',
        'finish_reminder_job',
        'finish_render_job',
        'finish_result_job',
        'fixture_delivery_command',
        'fixture_fault_probe',
        'fixture_optimizer_payload',
        'fixture_result_payload',
        'queue_ready_l1',
        'record_design_upload',
        'record_email_render',
        'record_render_upload',
        'record_section_render',
        'request_email_render',
        'request_section_render',
        'resolve_design_escalation',
        'resolve_designer_context',
        'review_design',
        'save_copy',
        'submit_design'
      ])
  loop
    execute format('drop function %s', fn);
    dropped := dropped + 1;
  end loop;
  -- One overload per name: a misspelled or missing name stops the migration.
  if dropped <> 35 then
    raise exception 'Expected to drop 35 functions, dropped %', dropped;
  end if;
end
$$;
