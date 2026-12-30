import styles from './journey.module.css'
import type { SampleEmail, SampleShape } from './template-samples'
import { templatePicture, type TemplateMessage } from './template-library'

/**
 * FLOW-LIB-001: one example message of a GROS template, drawn in GROS's own
 * colors. It is no store's email and says so: "Your store" is its sender.
 */
export function ExampleMessage({ message }: { message: TemplateMessage }) {
  return message.channel === 'text' ? (
    <p className={styles.exampleText}>{message.words}</p>
  ) : (
    <ExampleEmail email={message.email} />
  )
}

const productShapes: SampleShape[] = ['bottle', 'jar', 'box']

function ExampleEmail({ email }: { email: SampleEmail }) {
  const { picture, products, questions, tips, quote, button } = email
  if (email.design)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- its height is its own
      <img
        src={
          email.design.startsWith('blob:')
            ? email.design
            : templatePicture(email.design)
        }
        alt={email.title || 'Example email'}
        className={styles.exampleDesign}
      />
    )
  const drawn = picture ? (
    <span aria-hidden className={styles.examplePicture}>
      <Shape shape={picture.shape} />
    </span>
  ) : null
  return (
    <div className={styles.example} data-ground={email.ground}>
      <p className={styles.exampleLogo}>Your store</p>
      {picture?.first ? drawn : null}
      <p className={styles.exampleTitle}>{email.title}</p>
      {email.body ? <p className={styles.exampleBody}>{email.body}</p> : null}
      {picture?.first ? null : drawn}
      {products ? (
        <ul className={styles.exampleList}>
          {products.map((line, i) => (
            <li key={line}>
              <Shape shape={productShapes[i]!} />
              {line}
            </li>
          ))}
        </ul>
      ) : null}
      {questions ? (
        <ul className={styles.exampleList}>
          {questions.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {tips ? (
        <ol className={styles.exampleList}>
          {tips.map((line, i) => (
            <li key={line}>
              {tips.length > 1 ? (
                <span aria-hidden className={styles.exampleNumber}>
                  {i + 1}
                </span>
              ) : null}
              {line}
            </li>
          ))}
        </ol>
      ) : null}
      {quote ? <p className={styles.exampleQuote}>{quote}</p> : null}
      {button ? <p className={styles.exampleButton}>{button}</p> : null}
      <p className={styles.exampleFoot}>Your store · Unsubscribe</p>
    </div>
  )
}

/** A plain product, so no store's own shows. */
function Shape({ shape }: { shape: SampleShape }) {
  const body = 'var(--lime-deep)'
  const top = 'var(--on)'
  const label = 'var(--white)'
  return (
    <svg aria-hidden viewBox="0 0 100 130" fill="none">
      {shape === 'bottle' ? (
        <>
          <rect x="38" y="4" width="24" height="24" rx="4" fill={top} />
          <rect x="22" y="32" width="56" height="94" rx="14" fill={body} />
          <rect x="32" y="62" width="36" height="34" rx="4" fill={label} />
        </>
      ) : shape === 'jar' ? (
        <>
          <rect x="14" y="30" width="72" height="22" rx="6" fill={top} />
          <rect x="10" y="56" width="80" height="66" rx="14" fill={body} />
          <rect x="28" y="74" width="44" height="28" rx="4" fill={label} />
        </>
      ) : shape === 'box' ? (
        <>
          <rect x="6" y="34" width="88" height="88" rx="8" fill={body} />
          <rect x="6" y="34" width="88" height="24" rx="8" fill={top} />
          <rect x="42" y="34" width="16" height="42" fill={label} />
        </>
      ) : (
        <>
          <path d="M18 38h64l8 86H10z" fill={body} />
          <path
            d="M36 60V32a14 14 0 0 1 28 0v28"
            stroke={top}
            strokeWidth="6"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  )
}
