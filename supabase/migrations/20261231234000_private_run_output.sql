-- GROS-PRIV-001: an agent run's output can hold the full reply or draft of
-- somebody's private Ask GROS chat, and a run does not know its chat. Store
-- users keep reading how their runs went (agent, model, verdict, time); only
-- the server reads what an agent wrote. Rows that already exist are covered
-- too, and nothing is deleted: the Figma clone worker resumes from them.
revoke select (output) on public.agent_runs from public, anon, authenticated;
comment on column public.agent_runs.output is
  'What the agent wrote. Can hold private chat replies: service role only, never grant it to authenticated.';
