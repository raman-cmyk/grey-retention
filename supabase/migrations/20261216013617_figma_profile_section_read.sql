-- The trusted background archive reader needs this existing source.
-- Browser grants and row-level security remain unchanged.
grant select on public.brand_profile_sections to service_role;
