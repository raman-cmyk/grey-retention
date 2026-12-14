import Link from 'next/link'

/**
 * The Privacy Policy link on the way in (AUD-FIX-002, spec §8 "linked from
 * sign up"). Terms stays unlinked until Raman approves its text
 * (PROJECT_TODOS: the Terms page is a draft).
 */
export function LegalLinks({ signup = false }: { signup?: boolean }) {
  return (
    <p className="type-caption text-[var(--ink-soft)]">
      {signup ? 'How we use your data: ' : null}
      <Link
        href="/privacy"
        className="underline underline-offset-2 hover:text-[var(--ink)]"
      >
        Privacy policy
      </Link>
    </p>
  )
}
