# TEAM-INVITE-001 — Team invites go out by email

- Status: review
- Branch/worktree: `claude/project-thread-1mgusn`
- Owned paths: `lib/providers/invite-email*`, `features/team/actions*`, `features/team/invite-link.ts`, `features/settings/{invite-form,copy-invite-link,team-card}*`, `app/(gros-auth)/signup/page.tsx`
- Delivered: Invite and Resend on Settings, Team email the person a link when email sending is set up. Every invite has Copy link, which works without email. The link opens sign up with the address filled in. Sign-up confirmation emails now ask to come back to `/auth/callback`, which signs the person in.
- Changed contracts: `TeamPage` and Settings' `team` gained `emailsInvites`. New live adapter: Resend, by HTTPS, no dependency. It is off unless `EMAIL_PROVIDER_API_KEY` (starts with `re_`) and `EMAIL_FROM` are both set.
- Safety: the link gives no access; the invite is accepted only by the verified owner of the address. At most 20 invite emails per workspace, and per person across their workspaces, in 24 hours, counted from the workspace log. A failed email keeps the invite and says so. The workspace name is escaped, and left out when it holds a web address. No key or address is logged.
- Migrations: none. The log kind is still `invitation_simulated` and its detail still says simulated; nothing on screen shows that detail.
- Tests: `lib/providers/invite-email.test.ts`, `features/team/actions.test.ts`, `features/settings/team-card.test.tsx`, `components/auth/auth-forms.test.tsx`. Never sent a real email.
- Owner setup: a Resend account with the domain verified; the two values and `NEXT_PUBLIC_APP_URL` (the live https address; without it no invite is emailed) in Vercel, then redeploy; the same Resend account as custom SMTP in Supabase Auth (Supabase's built-in email is limited and may refuse people outside the Supabase team); Site URL and redirect URLs in Supabase Auth set to the live address.
- Known issues: admin console invites are still not emailed.
- Owner decision (30 Dec 2026): every GROS email, sign-in ones too, should come from his own address and app, not Supabase. Done by the owner setup above.
- Next consumer: none.
