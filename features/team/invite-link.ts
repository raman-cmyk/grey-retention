/**
 * Where an invited person starts: sign up, with their address filled in.
 * The link gives no access by itself; the invite is accepted only by the
 * verified owner of that address.
 */
export const inviteLink = (origin: string, email: string) =>
  `${origin.replace(/\/+$/, '')}/signup?email=${encodeURIComponent(email)}`
