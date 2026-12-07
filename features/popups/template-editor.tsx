'use client'

import type { Route } from 'next'
import { useState, useTransition, type ChangeEvent } from 'react'
import { Button, ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { cn } from '@/lib/utils'
import {
  checkTemplate,
  duplicateTemplate,
  saveTemplate,
  setTemplateStatus,
  type ActionAnswer,
  type CheckAnswer
} from './actions'
import type { TemplateSchema } from './compile'
import { Answer, TextArea } from './controls'
import type { TemplateStatus } from './data'
import { PreviewFrame } from './preview-frame'
import { TryIt } from './try-it'
import { Disclosure } from './ui-disclosure'
import { MappingTable } from './ui-mapping'
import { StepTitle } from './ui-steps'
import { VersionList, statusLine } from './ui-versions'

/**
 * POP-001: the admin adds a design in three steps, one card each. 1 Paste
 * the design (title, the HTML and CSS, the optional details folded away).
 * 2 Check: what GROS kept or refused, the sandboxed preview, and the
 * compact table of what the brand can change. 3 Save and publish: a note,
 * Save, then the saved versions with Publish on each. Saved versions never
 * change; publishing picks which one brand owners get.
 */

export type EditorTemplate = {
  id: string
  title: string
  description: string
  category: string
  tags: string[]
  coverUrl: string | null
  status: TemplateStatus
  publishedVersion: number | null
  versions: {
    version: number
    createdAt: string
    note: string
    errors: number
    html: string
    css: string
    schema: TemplateSchema
  }[]
}

const isCheck = (a: CheckAnswer | ActionAnswer): a is CheckAnswer =>
  'preview' in a

const emptySchema: TemplateSchema = { colors: [], texts: [], nextClass: null }

const severityWords = { error: 'Error', warning: 'Changed', note: 'Note' }
const severityOrder = { error: 0, warning: 1, note: 2 }

export function TemplateEditor({
  template,
  sample,
  exampleHref,
  initialCheck = null
}: {
  template: EditorTemplate | null
  /** A design to start from (the nine-card example). */
  sample?: { html: string; css: string }
  /** Where the example is offered from, on a blank new template. */
  exampleHref?: Route
  /** A check already run (fixtures and previews only). */
  initialCheck?: CheckAnswer | null
}) {
  const newest = template?.versions[0]
  const [title, setTitle] = useState(template?.title ?? '')
  const [description, setDescription] = useState(template?.description ?? '')
  const [category, setCategory] = useState(template?.category ?? 'Signup')
  const [tags, setTags] = useState((template?.tags ?? []).join(', '))
  const [coverUrl, setCoverUrl] = useState(template?.coverUrl ?? '')
  const [html, setHtml] = useState(newest?.html ?? sample?.html ?? '')
  const [css, setCss] = useState(newest?.css ?? sample?.css ?? '')
  const [schema, setSchema] = useState<TemplateSchema | null>(
    initialCheck?.schema ?? newest?.schema ?? null
  )
  const [check, setCheck] = useState<CheckAnswer | null>(initialCheck)
  const [checkedSource, setCheckedSource] = useState(
    initialCheck
      ? `${html}\u0000${css}\u0000${JSON.stringify(initialCheck.schema)}`
      : ''
  )
  const [note, setNote] = useState('')
  const [sourceAnswer, setSourceAnswer] = useState<ActionAnswer>({})
  const [saveAnswer, setSaveAnswer] = useState<ActionAnswer>({})
  const [tryIt, setTryIt] = useState(false)
  const [pending, start] = useTransition()

  const source = `${html}\u0000${css}\u0000${JSON.stringify(schema)}`
  const stale = !check || checkedSource !== source
  const issues = check
    ? [...check.issues].sort(
        (a, b) => severityOrder[a.severity] - severityOrder[b.severity]
      )
    : []
  const errors = issues.filter((i) => i.severity === 'error').length
  const changed = issues.length - errors
  const titleOk = title.trim().length >= 2

  const runCheck = (nextSchema: TemplateSchema | null = schema) =>
    start(async () => {
      const result = await checkTemplate({ html, css, schema: nextSchema })
      if (!isCheck(result)) {
        setSourceAnswer(result)
        return
      }
      setSourceAnswer({})
      setCheck(result)
      setSchema(result.schema)
      setCheckedSource(
        `${html}\u0000${css}\u0000${JSON.stringify(result.schema)}`
      )
    })

  const readFile =
    (set: (v: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      if (!file) return
      if (file.size > 200_000) {
        setSourceAnswer({ error: `${file.name} is larger than 200 KB.` })
        return
      }
      void file.text().then((text) => {
        set(text)
        setSourceAnswer({
          message: `Loaded ${file.name}. Check it before saving.`
        })
      })
    }

  const save = () =>
    start(async () => {
      const result = await saveTemplate({
        templateId: template?.id ?? null,
        meta: {
          title,
          description,
          category,
          tags: tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          coverUrl
        },
        html,
        css,
        schema,
        note
      })
      if (result) setSaveAnswer(result)
    })

  const status = (action: string, version: number | null = null) =>
    start(async () =>
      setSaveAnswer(await setTemplateStatus(template!.id, action, version))
    )

  const mapColor = (literal: string, slot: string) => {
    const base = schema ?? emptySchema
    const colors = base.colors.filter((c) => c.literal !== literal)
    if (slot)
      colors.push({
        literal,
        slot: slot as TemplateSchema['colors'][number]['slot']
      })
    setSchema({ ...base, colors })
  }
  const mapText = (className: string, slot: string) => {
    const base = schema ?? emptySchema
    const texts = base.texts.filter((t) => t.className !== className)
    if (slot)
      texts.push({
        className,
        slot: slot as TemplateSchema['texts'][number]['slot']
      })
    setSchema({ ...base, texts })
  }

  const saveWhy =
    errors > 0
      ? 'Fix the errors above first.'
      : stale
        ? 'Check the latest changes first.'
        : !titleOk
          ? 'Add a title first.'
          : 'A saved version is a draft until you publish it.'

  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      <Card>
        <StepTitle
          n={1}
          title="Paste the design"
          lead="The HTML and CSS of the popup, as designed. No JavaScript: GROS adds the close button, the sign-up form and the success step."
          end={
            exampleHref && !sample ? (
              <ButtonLink
                href={exampleHref}
                label="Start from the nine-card example"
                kind="quiet"
              />
            ) : undefined
          }
        />
        <div className="mt-[var(--space-6)] flex flex-col gap-[var(--space-5)]">
          <Field
            label="Title"
            value={title}
            maxLength={80}
            className="max-w-[560px]"
            onChange={(e) => setTitle(e.target.value)}
          />
          <Disclosure
            title="More details"
            summary="Category, description, tags and a cover picture. All optional."
          >
            <div className="grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
              <Field
                label="Category"
                value={category}
                maxLength={40}
                onChange={(e) => setCategory(e.target.value)}
              />
              <Field
                label="Tags, separated by commas"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
              />
              <Field
                label="Description"
                value={description}
                maxLength={400}
                onChange={(e) => setDescription(e.target.value)}
              />
              <div className="flex flex-col gap-[var(--space-2)]">
                <Field
                  label="Cover picture address"
                  value={coverUrl}
                  placeholder="https://…"
                  onChange={(e) => setCoverUrl(e.target.value)}
                />
                <p className="type-caption text-[var(--stone)]">
                  Without a cover, the gallery shows a live preview of the
                  style.
                </p>
              </div>
            </div>
          </Disclosure>
          <div className="grid grid-cols-1 gap-[var(--space-5)] xl:grid-cols-2">
            <SourceBox
              label="HTML"
              value={html}
              onChange={setHtml}
              accept=".html,.htm,text/html"
              upload="Upload an HTML file"
              onFile={readFile(setHtml)}
            />
            <SourceBox
              label="CSS"
              value={css}
              onChange={setCss}
              accept=".css,text/css"
              upload="Upload a CSS file"
              onFile={readFile(setCss)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-[var(--space-4)]">
            <Button
              label="Check and preview"
              disabled={pending || !html.trim()}
              onClick={() => runCheck()}
            />
            <Answer error={sourceAnswer.error} message={sourceAnswer.message} />
          </div>
        </div>
      </Card>

      <Card>
        <StepTitle
          n={2}
          title="Check"
          lead={
            check
              ? undefined
              : 'After the check: what GROS kept or refused, the preview, and what the brand can change.'
          }
        />
        {check ? (
          <div className="mt-[var(--space-6)] flex flex-col gap-[var(--space-6)]">
            <div className="flex flex-col gap-[var(--space-3)]">
              <p
                className={cn(
                  'type-body-strong',
                  errors > 0 && 'text-[var(--signal-ink)]'
                )}
                aria-live="polite"
              >
                {errors > 0
                  ? `${errors} ${errors === 1 ? 'thing' : 'things'} to fix`
                  : 'Looks good'}
                {changed > 0
                  ? ` · ${changed} ${changed === 1 ? 'change' : 'changes'} GROS made`
                  : ''}
              </p>
              <p className="type-body text-[var(--stone)]">
                {check.interaction}
              </p>
              {issues.length ? (
                <ul
                  className="flex flex-col gap-[var(--space-2)]"
                  aria-label="What the check found"
                >
                  {issues.map((i, n) => (
                    <li key={n} className="type-body">
                      <span
                        className={cn(
                          'font-semibold',
                          i.severity === 'error' && 'text-[var(--signal-ink)]'
                        )}
                      >
                        {severityWords[i.severity]}:
                      </span>{' '}
                      {i.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <div className="flex flex-col gap-[var(--space-4)]">
              <div className="flex flex-wrap items-center justify-between gap-[var(--space-3)]">
                <h3 className="type-body-strong">
                  Preview, with a sample brand and a sample 10% code
                </h3>
                <Button
                  kind="outline"
                  size="row"
                  label="Try it as a visitor"
                  aria-pressed={tryIt}
                  onClick={() => setTryIt((v) => !v)}
                />
              </div>
              {tryIt ? (
                <TryIt
                  key={check.preview}
                  document={check.preview}
                  code="SAMPLE10"
                  hasGame={check.interaction.startsWith('Card reveal')}
                />
              ) : (
                <PreviewFrame
                  document={check.preview}
                  code="SAMPLE10"
                  title="Template preview"
                />
              )}
            </div>

            <div className="flex flex-col gap-[var(--space-4)]">
              <div className="flex flex-col gap-[var(--space-1)]">
                <h3 className="type-body-strong">What the brand can change</h3>
                <p className="type-body text-[var(--stone)]">
                  Each colour and text here is filled in from the brand.
                  Everything else stays exactly as designed.
                </p>
              </div>
              <MappingTable
                detected={check.detected}
                schema={schema}
                onColor={mapColor}
                onText={mapText}
                onNext={(c) =>
                  setSchema({
                    ...(schema ?? emptySchema),
                    nextClass: c || null
                  })
                }
              />
              <div className="flex flex-wrap items-center gap-[var(--space-4)]">
                <Button
                  kind="outline"
                  label="Apply the mapping"
                  disabled={pending || !stale}
                  onClick={() => runCheck(schema)}
                />
                {stale ? (
                  <p className="type-caption text-[var(--stone)]">
                    The preview does not show these changes yet.
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </Card>

      <Card>
        <StepTitle n={3} title="Save and publish" />
        <div className="mt-[var(--space-6)] flex flex-col gap-[var(--space-5)]">
          <div className="flex flex-col gap-[var(--space-4)] lg:flex-row lg:items-end">
            <Field
              label="What changed (optional)"
              value={note}
              maxLength={300}
              className="flex-1"
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex flex-col gap-[var(--space-2)]">
              <Button
                label={template ? 'Save as a new version' : 'Save the template'}
                disabled={pending || stale || errors > 0 || !titleOk}
                onClick={save}
              />
            </div>
          </div>
          <p className="type-caption text-[var(--stone)]">{saveWhy}</p>
          <Answer error={saveAnswer.error} message={saveAnswer.message} />

          {template ? (
            <div className="flex flex-col gap-[var(--space-4)]">
              <p className="type-body">{statusLine(template)}</p>
              <VersionList
                template={template}
                pending={pending}
                onPublish={(v) => status('publish', v)}
                onEdit={(v) => {
                  setHtml(v.html)
                  setCss(v.css)
                  setSchema(v.schema)
                  setCheck(null)
                  setSourceAnswer({
                    message: `Version ${v.version} is in step 1. Check it to preview or save it again.`
                  })
                }}
              />
              <div className="flex flex-wrap gap-[var(--space-2)]">
                {template.status === 'published' ? (
                  <Button
                    kind="quiet"
                    label="Unpublish"
                    disabled={pending}
                    onClick={() => status('unpublish')}
                  />
                ) : null}
                {template.status === 'archived' ? (
                  <Button
                    kind="quiet"
                    label="Restore"
                    disabled={pending}
                    onClick={() => status('restore')}
                  />
                ) : (
                  <Button
                    kind="quiet"
                    label="Archive"
                    disabled={pending}
                    onClick={() => status('archive')}
                  />
                )}
                <Button
                  kind="quiet"
                  label="Duplicate"
                  disabled={pending}
                  onClick={() =>
                    start(async () =>
                      setSaveAnswer(
                        (await duplicateTemplate(template.id)) ?? {}
                      )
                    )
                  }
                />
              </div>
            </div>
          ) : (
            <p className="type-body text-[var(--stone)]">
              Save a version to publish it. Brand owners see a style only once a
              version is published.
            </p>
          )}
        </div>
      </Card>
    </div>
  )
}

/** One source box: the text area and the upload under it. */
function SourceBox({
  label,
  value,
  onChange,
  accept,
  upload,
  onFile
}: {
  label: string
  value: string
  onChange: (value: string) => void
  accept: string
  upload: string
  onFile: (event: ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <TextArea
        label={label}
        rows={14}
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <label className="type-caption flex flex-wrap items-center gap-[var(--space-2)] text-[var(--stone)]">
        {upload}
        <input
          type="file"
          accept={accept}
          onChange={onFile}
          aria-label={upload}
          className="type-caption"
        />
      </label>
    </div>
  )
}
