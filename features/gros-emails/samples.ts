/**
 * EMAIL-SET-001: every email GROS sends, in one list, with made-up words in
 * the ones GROS fills in. Admin, Emails from GROS, shows it.
 */
import {
  adminInvite,
  changeEmail,
  confirmEmail,
  emailChanged,
  newMessage,
  notice,
  passwordChanged,
  resetPassword,
  supportAnswer,
  teamInvite,
  welcome
} from './emails'
import type { BuiltEmail } from './layout'

export type GrosEmail = {
  key: string
  name: string
  /** When a person gets it. */
  when: string
  /** `supabase`: its name in Supabase's own list of templates. */
  supabase?: string
  build: (app: string) => BuiltEmail
}
export type GrosEmailGroup = { name: string; emails: GrosEmail[] }

const person = 'sara@cedarlane.example'
const store = 'Cedar Lane'

export const grosEmailGroups: GrosEmailGroup[] = [
  {
    name: 'Account',
    emails: [
      {
        key: 'confirm',
        name: 'Confirm email',
        when: 'After sign up',
        supabase: 'Confirm sign up',
        build: confirmEmail
      },
      {
        key: 'reset',
        name: 'Reset password',
        when: 'After Send reset link',
        supabase: 'Reset password',
        build: resetPassword
      },
      {
        key: 'change-email',
        name: 'Change email',
        when: 'After a new email in Settings',
        supabase: 'Change email address',
        build: changeEmail
      },
      {
        key: 'password-changed',
        name: 'Password changed',
        when: 'After a new password',
        supabase: 'Password changed',
        build: passwordChanged
      },
      {
        key: 'email-changed',
        name: 'Email changed',
        when: 'After the email changed',
        supabase: 'Email address changed',
        build: emailChanged
      }
    ]
  },
  {
    name: 'Welcome and team',
    emails: [
      {
        key: 'welcome',
        name: 'Welcome',
        when: 'After a store is made',
        build: (app) => welcome(app, { store })
      },
      {
        key: 'team-invite',
        name: 'Team invite',
        when: 'After Invite or Resend',
        build: (app) =>
          teamInvite(app, {
            to: person,
            store,
            role: 'Manager',
            link: `${app}/signup?email=${encodeURIComponent(person)}`
          })
      },
      {
        key: 'admin-invite',
        name: 'Admin invite',
        when: 'After an invite in Admin team',
        build: (app) =>
          adminInvite(app, {
            to: person,
            role: 'Admin',
            link: `${app}/signup?email=${encodeURIComponent(person)}`
          })
      }
    ]
  },
  {
    name: 'News about the store',
    emails: [
      {
        key: 'plan-ready',
        name: 'Plan ready',
        when: 'When a plan is ready',
        build: (app) =>
          notice(app, {
            kind: 'plan_ready',
            message: 'Your 15-day plan is ready',
            path: '/plan',
            store
          })
      },
      {
        key: 'drafts-ready',
        name: 'Drafts ready',
        when: 'An hour after the last draft',
        build: (app) =>
          notice(app, {
            kind: 'drafts_ready',
            message: '12 of 15 drafts are in Klaviyo',
            path: '/plan',
            store
          })
      },
      {
        key: 'results-in',
        name: 'Results in',
        when: 'First results of an email, once a day at most',
        build: (app) =>
          notice(app, {
            kind: 'results_in',
            message: 'Results are in for the Tuesday, Jan 5 email',
            path: '/plan',
            store
          })
      },
      {
        key: 'popup-alert',
        name: 'Popup needs you',
        when: 'When a live popup has a problem',
        build: (app) =>
          notice(app, {
            kind: 'popup_alert',
            message: 'The code in your Welcome popup stopped working.',
            path: '/popups',
            store
          })
      },
      {
        key: 'need-stopped',
        name: 'Something stopped',
        when: 'When a connection GROS needs stops',
        build: (app) =>
          notice(app, {
            kind: 'need_stopped',
            message: 'GROS can no longer read your Klaviyo. Connect it again.',
            path: '/brand/needs',
            store
          })
      },
      {
        key: 'credits',
        name: 'Credits',
        when: 'When credits run low, run out or are added',
        build: (app) =>
          notice(app, {
            kind: 'credits',
            message: 'You have 40 credits left.',
            path: '/settings/credits',
            store
          })
      }
    ]
  },
  {
    name: 'Help',
    emails: [
      {
        key: 'support-answer',
        name: 'Support answer',
        when: 'After an admin answers',
        build: (app) =>
          supportAnswer(app, {
            subject: 'How do I change my send time?',
            reply:
              'Hi Sara,\n\nOpen Campaigns, press the email and pick a new time. It changes in Klaviyo too.'
          })
      },
      {
        key: 'new-message',
        name: 'New message, to admins',
        when: 'After a store question, a contact message or a demo request',
        build: (app) =>
          newMessage(app, {
            from: 'demo',
            who: 'Sara Lind',
            email: person,
            message: 'We sell linen bedding. Can you show us the popups?'
          })
      }
    ]
  }
]

export const grosEmails = grosEmailGroups.flatMap((g) => g.emails)

/** Supabase's own variables, as a person would read them. */
export function withSampleWords(email: BuiltEmail, app: string): BuiltEmail {
  const fill = (text: string) =>
    text
      .replaceAll('{{ .Email }}', person)
      .replaceAll('{{ .NewEmail }}', 'hello@cedarlane.example')
      .replaceAll('{{ .OldEmail }}', 'old@cedarlane.example')
      .replaceAll('{{ .ConfirmationURL }}', `${app}/login`)
  return {
    subject: fill(email.subject),
    html: fill(email.html),
    text: fill(email.text)
  }
}
