# EMAIL-SET-001 — Every email GROS itself sends, designed

- Status: in review
- Branch/worktree: `claude/project-thread-y634kh`
- Commit(s): see the pull request.
- Owner request (2 Jan 2027): "Setup all the different kind of emails, and also design it", with the plain reset password email. Read as: the emails GROS sends to its own users and admins, not the campaigns and flows of a store.
- Delivered:
  - 16 emails in one look (`features/gros-emails/layout.ts`, words in `emails.ts`), each with its own picture drawn by `scripts/gros-email-art.mjs`. Square buttons, no pills, a phone layout and a plain text version.
  - Account: confirm email, reset password, change email, password changed, email changed. Supabase Auth sends these, so the app cannot change them: Admin, Emails from GROS has Copy subject and Copy design for each.
  - Sent by GROS through Resend: welcome (a new store), team invite, admin invite, six kinds of store news, the answer to a support question, and a new message for the super admins (a support question, Contact, Book a demo; at most 20 a day, to at most 5 admins).
  - Admin, Emails from GROS (`/admin/gros-emails`): every email as people get it, and Send a test to me when sending is set up.
  - The notice sweep now really sends. Before, it only recorded them. Every kind of notice is emailed, results at most once a day, and one that fails goes at the next sweep.
- Changed contracts: `lib/providers/invite-email.ts` is now `lib/providers/email.ts` (`emailSender`). `NotificationEmailPort` gets the message and the link. `notificationMailer` is replaced by `noticeMailer(db)`. The notifications read model has `emailSends`.
- Migrations: `20270102000100_gros_notice_emails.sql` (wider delivery states, all notice kinds, `settle_notification_email`).
- Owner setup:
  1. Supabase, Authentication, Email Templates: paste the subject and design of the five account emails. Password changed and Email address changed must also be switched on there. Keep `{{ .ConfirmationURL }}` as it is, and keep click tracking off in Resend.
  2. Vercel: `EMAIL_PROVIDER_API_KEY` (a `re_` key) and `EMAIL_FROM`, then redeploy. Without them nothing is sent and every screen says so.
- Known issues: no email was sent for real. Checked in Chromium at computer and phone width, not in Gmail or Outlook. Store news goes only to owners who switch email on in Notifications (off by default). The old previews `public/email-previews.html` and `email-previews/{verify,reset,welcome}.html` are left as they were. The generated database types are older than the migrations, so the new command uses `untyped`.
- Next consumer: the owner does the two setup steps.
- Owned paths: `features/gros-emails`, `app/(admin)/admin/gros-emails`, `public/email-previews/img`, `scripts/gros-email-art.mjs`, `lib/providers/email.ts`, `lib/providers/notification-email.ts`, `features/notifications/email.ts`.
