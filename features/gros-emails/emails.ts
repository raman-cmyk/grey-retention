/**
 * EMAIL-SET-001: the words of every email GROS itself sends. Pure. The five
 * account emails are sent by Supabase Auth, which fills in `{{ .Email }}` and
 * the like; the owner copies them from Admin, Emails from GROS. GROS sends
 * the others (features/gros-emails/send.ts).
 */
import { buildEmail, oneLine, type BuiltEmail } from './layout'

/**
 * A store's or person's name as it may stand in an email from GROS: one
 * short line, and never a web address, which mail apps would make a link.
 */
export function mailName(name: string, instead = 'a team') {
  const line = oneLine(name, 60).replaceAll('*', '')
  return !line || /:\/\/|www\.|\S\.\p{L}{2,}/iu.test(line) ? instead : line
}
const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max).trimEnd()}…` : text
/** Someone's words inside a sentence, without our own bold marks. */
const words = (text: string, max = 200) =>
  cut(oneLine(text, max + 1), max).replaceAll('*', '')

const origin = (app: string) => app.replace(/\/+$/, '')
const accountReason =
  'You get this email because this address has a GROS account.'

/* Account emails: sent by Supabase Auth, its variables left as they are. */

export const confirmEmail = (app: string): BuiltEmail =>
  buildEmail(
    {
      art: 'confirm',
      subject: 'Confirm your email',
      preheader: 'One press and your GROS account is open.',
      title: 'Confirm your email',
      body: [
        'Press the button to confirm **{{ .Email }}** and open your GROS account.'
      ],
      button: { label: 'Confirm my email', href: '{{ .ConfirmationURL }}' },
      showLink: true,
      note: 'Did not sign up for GROS? Ignore this email and nothing happens.',
      reason: 'You get this email because this address was used to sign up.'
    },
    app
  )

export const resetPassword = (app: string): BuiltEmail =>
  buildEmail(
    {
      art: 'reset',
      subject: 'Reset your password',
      preheader: 'Choose a new password for GROS.',
      title: 'Choose a new password',
      body: [
        'Someone asked to reset the GROS password for **{{ .Email }}**.',
        'Open the link in the same browser you asked from.'
      ],
      button: {
        label: 'Choose a new password',
        href: '{{ .ConfirmationURL }}'
      },
      showLink: true,
      note: 'Was it not you? Ignore this email. Your password stays the same.',
      reason: accountReason
    },
    app
  )

export const changeEmail = (app: string): BuiltEmail =>
  buildEmail(
    {
      art: 'change-email',
      subject: 'Confirm your new email',
      preheader: 'Your GROS email changes after you confirm.',
      title: 'Confirm your new email',
      body: [
        'You asked to change your GROS email from **{{ .Email }}** to **{{ .NewEmail }}**.',
        'Did this email come to both addresses? Then press the button in both.'
      ],
      button: { label: 'Confirm the change', href: '{{ .ConfirmationURL }}' },
      showLink: true,
      note: 'Did not ask for this? Do not press the button, and change your password.',
      reason: accountReason
    },
    app
  )

export const passwordChanged = (app: string): BuiltEmail =>
  buildEmail(
    {
      art: 'password-changed',
      subject: 'Your password was changed',
      preheader: 'Was it you? Then there is nothing to do.',
      title: 'Your password was changed',
      body: [
        'The GROS password for **{{ .Email }}** was just changed. Was it you? Then there is nothing to do.',
        'Was it not you? Choose a new password now.'
      ],
      button: {
        label: 'Choose a new password',
        href: `${origin(app)}/forgot-password`
      },
      reason: accountReason
    },
    app
  )

export const emailChanged = (app: string): BuiltEmail =>
  buildEmail(
    {
      art: 'email-changed',
      subject: 'Your email was changed',
      preheader: 'Log in to GROS with your new email from now on.',
      title: 'Your email was changed',
      body: [
        'Your GROS email changed from **{{ .OldEmail }}** to **{{ .Email }}**. Log in with the new one from now on.',
        'Was it not you? Write to us right away.'
      ],
      button: { label: 'Contact us', href: `${origin(app)}/contact` },
      reason: accountReason
    },
    app
  )

/* Emails GROS sends itself. */

export function teamInvite(
  app: string,
  v: { to: string; store: string; role: string; link: string }
): BuiltEmail {
  const store = mailName(v.store)
  return buildEmail(
    {
      art: 'team-invite',
      subject: `You are invited to ${store} on GROS`,
      preheader: `Join as ${v.role}. The invite ends in 7 days.`,
      title: `Join ${store} on GROS`,
      body: [
        `You are invited as **${v.role}**. Create your account with this address: **${v.to}**. Then press Accept invite.`,
        'Already have an account? Open the same link and press Log in.'
      ],
      button: { label: 'Join the team', href: v.link },
      showLink: true,
      note: 'The invite ends in 7 days. Did not expect it? You can ignore this email.',
      reason: 'You get this email because someone invited this address.'
    },
    app
  )
}

export function adminInvite(
  app: string,
  v: { to: string; role: string; link: string }
): BuiltEmail {
  return buildEmail(
    {
      art: 'admin-invite',
      subject: 'You are invited to the GROS admin team',
      preheader: `Join as ${v.role}.`,
      title: 'Join the GROS admin team',
      body: [`You are invited as **${v.role}**.`],
      steps: [
        {
          title: 'Create your account',
          text: `Use this address: ${v.to}. Already have one? Skip this step.`
        },
        { title: 'Confirm your email', text: 'We send you a link for it.' },
        {
          title: 'Sign in to the admin',
          text: `Go to ${origin(app)}/admin/login`
        }
      ],
      button: { label: 'Create my account', href: v.link },
      note: 'Did not expect this? You can ignore this email.',
      reason: 'You get this email because someone invited this address.'
    },
    app
  )
}

export function welcome(app: string, v: { store: string }): BuiltEmail {
  const store = mailName(v.store, 'Your store')
  return buildEmail(
    {
      art: 'welcome',
      subject: 'Welcome to GROS',
      preheader: 'Three steps to your first email.',
      title: 'Welcome to GROS',
      body: [`**${store}** is on GROS now. Three steps to your first email:`],
      steps: [
        {
          title: 'Connect Klaviyo',
          text: 'GROS reads your products and your past emails there.'
        },
        {
          title: 'Set your biggest discount',
          text: 'GROS never offers more than this.'
        },
        {
          title: 'Make your first email',
          text: 'GROS writes and designs it. You find it in Klaviyo as a draft.'
        }
      ],
      button: { label: 'Finish my setup', href: `${origin(app)}/setup` },
      reason: 'You get this email because you made a store on GROS.'
    },
    app
  )
}

/** The notices GROS emails, with what stands around the notice's own line. */
const notices = {
  plan_ready: {
    art: 'plan-ready',
    title: null,
    body: 'Look at the days, the ideas and the offers. Change what you like, then create the emails.',
    button: 'Open my plan'
  },
  drafts_ready: {
    art: 'drafts-ready',
    title: null,
    body: 'Check each email, then schedule the ones you like.',
    button: 'See my drafts'
  },
  results_in: {
    art: 'results-in',
    title: null,
    body: 'See the opens, the clicks and the sales.',
    button: 'See the results'
  },
  popup_alert: {
    art: 'popup-alert',
    title: 'Your popup needs you',
    body: null,
    button: 'Open the popup'
  },
  need_stopped: {
    art: 'need-stopped',
    title: 'Something GROS needs stopped',
    body: null,
    button: 'See what to do'
  },
  credits: {
    art: 'credits',
    title: 'About your credits',
    body: null,
    button: 'See my credits'
  }
} as const
export type NoticeEmailKind = keyof typeof notices
export const isNoticeEmailKind = (kind: string): kind is NoticeEmailKind =>
  Object.hasOwn(notices, kind)

/** `message`: the notice as the app shows it. `path`: a page of the app. */
export function notice(
  app: string,
  v: { kind: NoticeEmailKind; message: string; path: string; store: string }
): BuiltEmail {
  const look = notices[v.kind]
  const message = words(v.message, 300)
  const store = mailName(v.store, 'your store')
  const title = look.title ?? message
  return buildEmail(
    {
      art: look.art,
      subject: title,
      preheader: look.title ? message : look.body!,
      title,
      body: [look.body ?? message],
      button: { label: look.button, href: `${origin(app)}${v.path}` },
      reason: `You get this email because email notifications are on for ${store}.`,
      settings: `${origin(app)}/notifications`
    },
    app
  )
}

export function supportAnswer(
  app: string,
  v: { subject: string; reply: string }
): BuiltEmail {
  return buildEmail(
    {
      art: 'support-answer',
      subject: 'GROS answered your question',
      preheader: words(v.reply, 120),
      title: 'We answered your question',
      body: [`You asked: **${words(v.subject)}**`],
      quote: cut(v.reply.trim(), 2000),
      button: {
        label: 'Open the conversation',
        href: `${origin(app)}/settings?section=help#support`
      },
      reason: 'You get this email because you asked GROS support.'
    },
    app
  )
}

/** To the GROS admins: a store's question, or a message from the website. */
export function newMessage(
  app: string,
  v: {
    from: 'store' | 'contact' | 'demo'
    /** Who wrote: the store, or the visitor's name. */
    who: string
    /** The visitor's address. */
    email?: string
    about?: string
    message?: string | null
  }
): BuiltEmail {
  const title = {
    store: 'A store asked a question',
    contact: 'New message from the website',
    demo: 'Someone wants a demo'
  }[v.from]
  const who = words(v.who, 120)
  return buildEmail(
    {
      art: 'new-message',
      subject: title,
      preheader: v.message ? words(v.message, 120) : `From ${who}`,
      title,
      body: [
        `From **${who}**${v.email ? `, ${words(v.email, 254)}` : ''}`,
        ...(v.about ? [`About: **${words(v.about)}**`] : [])
      ],
      ...(v.message ? { quote: cut(v.message.trim(), 2000) } : {}),
      button: {
        label: 'Open and answer',
        href: `${origin(app)}/admin/${v.from === 'store' ? 'support' : 'new-clients'}`
      },
      reason: 'You get this email because you are a GROS admin.'
    },
    app
  )
}
