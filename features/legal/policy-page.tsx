import type { PolicyDraft } from './drafts'

/** A policy as a plain page: a draft's notice first, always. */
export function PolicyPage({ draft }: { draft: PolicyDraft }) {
  return (
    <article>
      {draft.draftNotice && (
        <p
          role="note"
          className="type-body mb-6 rounded-[var(--radius-md)] bg-[var(--lime-soft)] p-4 text-[var(--ink)]"
        >
          {draft.draftNotice}
        </p>
      )}
      <h1 className="type-title">{draft.title}</h1>
      {draft.sections.map((s) => (
        <section key={s.heading} className="mt-8">
          <h2 className="type-heading">{s.heading}</h2>
          {s.paragraphs.map((p, i) => (
            <p key={i} className="type-body mt-3 text-[var(--ink-soft)]">
              {p}
            </p>
          ))}
        </section>
      ))}
    </article>
  )
}
