# POP-PHOTO-304 — Read the photo checks as a member again

- Status: merging (owner approved putting POP-PHOTO-303 live; this repairs it)
- Branch: `claude/popup-photos-read`
- Cause: POP-PHOTO-303 read `promotional_words`, a column members may not select. The refused column failed the whole read, so popups fell back to unchecked product photos.
- Fix: the same words are read from `catalog_label`, which members may select. No migration or permission change.
- Tests: `photo-check.test.tsx` (a store's real answers, and every column asked for is granted to members). The read was also run against the live database as a member, read only.
