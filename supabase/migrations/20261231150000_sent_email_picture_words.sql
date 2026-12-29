-- ANGLE-009. Many sent emails are pictures with the words inside them. GROS
-- reads those words once per email and keeps them here, so finding its angle
-- again never opens or pays for the pictures again.
--
-- * picture_words: what the email's pictures say; null when they say nothing
--   or could not be read.
-- * pictures_read_at: when they were read; null means not (yet).
-- * picture_tries: how often a read of them failed. After the third time the
--   email is read from its text alone, so its angle never waits without end.
--
-- Additive only. The mirror's pull never writes these, as with the angle
-- columns. Same rights and policies as the rest of the table: members read
-- their own workspace, only the server writes.
alter table public.klaviyo_campaigns
  add column picture_words text check (length(btrim(picture_words)) between 1 and 4000),
  add column pictures_read_at timestamptz,
  add column picture_tries smallint not null default 0 check (picture_tries between 0 and 3);
