'use client'

import type { Route } from 'next'
import { useState, useTransition, type ChangeEvent } from 'react'
import { Button } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { setTemplateStatus, type ActionAnswer } from './actions'
import { importPopupZip, type ImportReport } from './bulk-actions'
import { Answer } from './controls'

/**
 * POP-001 "Add many at once": choose a zip, check and import it, read the
 * report, then (optionally) publish every draft the import made. Each row
 * says in plain words what happened to that popup.
 */

const isReport = (a: ImportReport | ActionAnswer): a is ImportReport =>
  'saved' in a

type PublishOutcome = { id: string; title: string; answer: ActionAnswer }

export function BulkUpload() {
  const [file, setFile] = useState<File | null>(null)
  const [report, setReport] = useState<ImportReport | null>(null)
  const [answer, setAnswer] = useState<ActionAnswer>({})
  const [published, setPublished] = useState<PublishOutcome[] | null>(null)
  const [pending, start] = useTransition()

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0] ?? null
    setFile(chosen)
    setReport(null)
    setPublished(null)
    setAnswer(
      chosen && chosen.size > 10 * 1024 * 1024
        ? { error: `${chosen.name} is larger than 10 MB.` }
        : {}
    )
  }

  const run = () =>
    start(async () => {
      if (!file) return
      const data = new FormData()
      data.set('zip', file)
      const result = await importPopupZip(data)
      if (!isReport(result)) {
        setAnswer(result)
        return
      }
      setReport(result)
      setPublished(null)
      setAnswer({
        message: `${result.saved.length} saved as drafts, ${result.refused.length} refused, ${result.failures.length} files skipped.`
      })
    })

  const publishAll = () =>
    start(async () => {
      if (!report) return
      const outcomes: PublishOutcome[] = []
      for (const s of report.saved) {
        const a = await setTemplateStatus(s.id, 'publish', s.version)
        outcomes.push({ id: s.id, title: s.title, answer: a })
      }
      setPublished(outcomes)
      const ok = outcomes.filter((o) => !o.answer.error).length
      setAnswer(
        ok === outcomes.length
          ? { message: `All ${ok} published. Brand owners can now use them.` }
          : {
              error: `${ok} of ${outcomes.length} published. The rest say why below.`
            }
      )
    })

  return (
    <Card>
      <h2 className="type-title">Add many at once</h2>
      <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
        Upload one zip with a folder per popup: each folder holds index.html, an
        optional style.css and an optional popup.json with the title,
        description, category and tags. Every popup that passes the check is
        saved as a draft; nothing is published until you say so.
      </p>
      <div className="mt-[var(--space-5)] flex flex-wrap items-center gap-[var(--space-3)]">
        <label className="type-caption text-[var(--stone)]">
          Choose a .zip file{' '}
          <input
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            aria-label="Choose a zip of popup templates"
            onChange={choose}
            disabled={pending}
          />
        </label>
        <Button
          label={
            pending && !report ? 'Checking and importing…' : 'Check and import'
          }
          disabled={pending || !file || !!answer.error}
          onClick={run}
        />
        <Answer error={answer.error} message={answer.message} />
      </div>

      {report ? (
        <div className="mt-[var(--space-6)] flex flex-col gap-[var(--space-6)]">
          <section aria-labelledby="bulk-saved">
            <h3 id="bulk-saved" className="type-heading">
              Saved as drafts ({report.saved.length})
            </h3>
            {report.saved.length === 0 ? (
              <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
                Nothing was saved.
              </p>
            ) : (
              <table className="mt-[var(--space-3)] w-full text-left">
                <thead>
                  <tr className="type-label text-[var(--stone)]">
                    <th className="py-[var(--space-2)] pr-[var(--space-4)]">
                      Popup
                    </th>
                    <th className="py-[var(--space-2)] pr-[var(--space-4)]">
                      What GROS changed
                    </th>
                    <th className="py-[var(--space-2)]">Published?</th>
                  </tr>
                </thead>
                <tbody>
                  {report.saved.map((s) => {
                    const outcome = published?.find((p) => p.id === s.id)
                    return (
                      <tr
                        key={s.id}
                        className="type-body border-t border-[var(--mist)] align-top"
                      >
                        <td className="py-[var(--space-3)] pr-[var(--space-4)]">
                          <Link
                            href={`/admin/popups/${s.id}` as Route}
                            className="type-body-strong underline"
                          >
                            {s.title}
                          </Link>
                          <span className="type-caption block text-[var(--stone)]">
                            Version {s.version}
                          </span>
                        </td>
                        <td className="py-[var(--space-3)] pr-[var(--space-4)] text-[var(--stone)]">
                          {s.warnings.length === 0 ? (
                            'Nothing'
                          ) : (
                            <ul className="flex flex-col gap-[var(--space-1)]">
                              {s.warnings.map((w, n) => (
                                <li key={n}>{w}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                        <td className="py-[var(--space-3)]">
                          {!outcome
                            ? 'Draft'
                            : outcome.answer.error
                              ? `No: ${outcome.answer.error}`
                              : 'Yes'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
            {report.saved.length > 0 && !published ? (
              <div className="mt-[var(--space-4)] flex flex-wrap items-center gap-[var(--space-3)]">
                <Button
                  kind="outline"
                  size="row"
                  label={
                    pending
                      ? 'Publishing…'
                      : `Publish all ${report.saved.length} drafts from this import`
                  }
                  disabled={pending}
                  onClick={publishAll}
                />
                <p className="type-caption text-[var(--stone)]">
                  Brand owners see a style only after it is published.
                </p>
              </div>
            ) : null}
          </section>

          <section aria-labelledby="bulk-refused">
            <h3 id="bulk-refused" className="type-heading">
              Refused ({report.refused.length})
            </h3>
            {report.refused.length === 0 ? (
              <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
                Nothing was refused.
              </p>
            ) : (
              <ul className="mt-[var(--space-3)] flex flex-col gap-[var(--space-3)]">
                {report.refused.map((r) => (
                  <li key={r.name} className="type-body">
                    <p className="type-body-strong">{r.name}</p>
                    <ul className="text-[var(--signal-ink)]">
                      {r.errors.map((e, n) => (
                        <li key={n}>{e}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="bulk-failures">
            <h3 id="bulk-failures" className="type-heading">
              Files skipped ({report.failures.length})
            </h3>
            {report.failures.length === 0 ? (
              <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
                Every file in the zip was read.
              </p>
            ) : (
              <ul className="mt-[var(--space-3)] flex flex-col gap-[var(--space-1)]">
                {report.failures.map((f, n) => (
                  <li key={n} className="type-body text-[var(--stone)]">
                    {f.error}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </Card>
  )
}
