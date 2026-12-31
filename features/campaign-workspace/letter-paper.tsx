import {
  offerLine,
  psMark,
  seenText,
  type Letter
} from '@/features/letter/letter'

/** A written text email, as the reader gets it. */
export function LetterPaper({
  letter,
  busy = false
}: {
  letter: Letter
  busy?: boolean
}) {
  return (
    <article
      className="campaign-letter-paper"
      aria-label="Your email"
      aria-busy={busy}
    >
      <header>
        <strong>{letter.subject}</strong>
        {letter.preheader ? <span>{letter.preheader}</span> : null}
      </header>
      {letter.greeting ? <p>{letter.greeting}</p> : null}
      {letter.body.map((text, index) => (
        <p key={index}>{seenText(text)}</p>
      ))}
      {letter.offer ? <p>{offerLine(letter.offer)}</p> : null}
      <p>
        {letter.signoff}
        <br />
        {letter.signature}
        {letter.role ? (
          <>
            <br />
            {letter.role}
          </>
        ) : null}
      </p>
      {letter.ps ? <p>P.S. {seenText(letter.ps.replace(psMark, ''))}</p> : null}
    </article>
  )
}
