'use client'

import { useState, useTransition, type ChangeEvent } from 'react'
import { Button } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import {
  checkTemplate,
  duplicateTemplate,
  saveTemplate,
  setTemplateStatus,
  type ActionAnswer,
  type CheckAnswer
} from './actions'
import type { TemplateSchema } from './compile'
import { Answer, Select, TextArea } from './controls'
import type { TemplateStatus } from './data'
import { PreviewFrame } from './preview-frame'
import { colorSlots, slotLabels, textSlots } from './slots'
import { TryIt } from './try-it'

/**
 * POP-001: the admin's template editor. Paste or upload the HTML and CSS,
 * check them (every change GROS made is listed), map the layout's colours
 * and text onto brand slots, try it in a sandboxed desktop and mobile
 * preview, then save it as a new version. Saved versions never change;
 * publishing picks which one brand owners get.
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

export function TemplateEditor({
  template,
  sample
}: {
  template: EditorTemplate | null
  sample?: { html: string; css: string }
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
    newest?.schema ?? null
  )
  const [check, setCheck] = useState<CheckAnswer | null>(null)
  const [checkedSource, setCheckedSource] = useState('')
  const [note, setNote] = useState('')
  const [answer, setAnswer] = useState<ActionAnswer>({})
  const [tryIt, setTryIt] = useState(false)
  const [pending, start] = useTransition()
  const source = `${html}\u0000${css}\u0000${JSON.stringify(schema)}`
  const stale = !check || checkedSource !== source
  const errors = check?.issues.filter((i) => i.severity === 'error').length ?? 0

  const runCheck = (nextSchema: TemplateSchema | null = schema) =>
    start(async () => {
      const result = await checkTemplate({ html, css, schema: nextSchema })
      if (!isCheck(result)) {
        setAnswer(result)
        return
      }
      setAnswer({})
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
        setAnswer({ error: `${file.name} is larger than 200 KB.` })
        return
      }
      void file.text().then((text) => {
        set(text)
        setAnswer({ message: `Loaded ${file.name}. Check it before saving.` })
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
      if (result) setAnswer(result)
    })

  const status = (action: string, version: number | null = null) =>
    start(async () =>
      setAnswer(await setTemplateStatus(template!.id, action, version))
    )

  const mapColor = (literal: string, slot: string) => {
    const base = schema ?? { colors: [], texts: [], nextClass: null }
    const colors = base.colors.filter((c) => c.literal !== literal)
    if (slot)
      colors.push({
        literal,
        slot: slot as TemplateSchema['colors'][number]['slot']
      })
    const next = { ...base, colors }
    setSchema(next)
  }
  const mapText = (className: string, slot: string) => {
    const base = schema ?? { colors: [], texts: [], nextClass: null }
    const texts = base.texts.filter((t) => t.className !== className)
    if (slot)
      texts.push({
        className,
        slot: slot as TemplateSchema['texts'][number]['slot']
      })
    setSchema({ ...base, texts })
  }

  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      {template ? (
        <Card>
          <h2 className="type-title">Versions</h2>
          <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
            {template.status === 'archived'
              ? 'Archived: brand owners do not see this style. Their popups keep working.'
              : template.publishedVersion
                ? `Brand owners get version ${template.publishedVersion}. Popups made earlier keep their version until the owner upgrades.`
                : 'Not published: brand owners do not see this style yet.'}
          </p>
          <ul
            className="mt-[var(--space-5)] flex flex-col gap-[var(--space-3)]"
            aria-label="Saved versions"
          >
            {template.versions.map((v) => (
              <li
                key={v.version}
                className="flex flex-wrap items-center justify-between gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)] px-[var(--space-5)] py-[var(--space-3)]"
              >
                <div>
                  <p className="type-body-strong">
                    Version {v.version}
                    {template.publishedVersion === v.version
                      ? ' · Live for brand owners'
                      : ''}
                  </p>
                  <p className="type-caption text-[var(--stone)]">
                    {new Date(v.createdAt).toLocaleString('en-GB', {
                      dateStyle: 'medium',
                      timeStyle: 'short'
                    })}
                    {v.note ? ` · ${v.note}` : ''}
                    {v.errors ? ` · ${v.errors} errors` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-[var(--space-2)]">
                  <Button
                    kind="quiet"
                    label="Edit from this version"
                    onClick={() => {
                      setHtml(v.html)
                      setCss(v.css)
                      setSchema(v.schema)
                      setCheck(null)
                      setAnswer({
                        message: `Version ${v.version} is in the editor below.`
                      })
                    }}
                  />
                  {template.publishedVersion !== v.version &&
                  template.status !== 'archived' ? (
                    <Button
                      kind="outline"
                      size="row"
                      label={`Publish version ${v.version}`}
                      disabled={pending || v.errors > 0}
                      onClick={() => status('publish', v.version)}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-[var(--space-5)] flex flex-wrap gap-[var(--space-2)]">
            {template.status === 'published' ? (
              <Button
                kind="outline"
                size="row"
                label="Unpublish"
                disabled={pending}
                onClick={() => status('unpublish')}
              />
            ) : null}
            {template.status === 'archived' ? (
              <Button
                kind="outline"
                size="row"
                label="Restore"
                disabled={pending}
                onClick={() => status('restore')}
              />
            ) : (
              <Button
                kind="outline"
                size="row"
                label="Archive"
                disabled={pending}
                onClick={() => status('archive')}
              />
            )}
            <Button
              kind="outline"
              size="row"
              label="Duplicate"
              disabled={pending}
              onClick={() =>
                start(async () =>
                  setAnswer((await duplicateTemplate(template.id)) ?? {})
                )
              }
            />
          </div>
        </Card>
      ) : null}

      <Card>
        <h2 className="type-title">Details</h2>
        <div className="mt-[var(--space-5)] grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
          <Field
            label="Title"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Field
            label="Category"
            value={category}
            maxLength={40}
            onChange={(e) => setCategory(e.target.value)}
          />
          <Field
            label="Description"
            value={description}
            maxLength={400}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Field
            label="Tags, separated by commas"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
          />
          <Field
            label="Cover picture address (optional)"
            value={coverUrl}
            placeholder="https://…"
            onChange={(e) => setCoverUrl(e.target.value)}
          />
          <p className="type-caption self-end text-[var(--stone)]">
            Without a cover, the gallery shows a live preview of the style.
          </p>
        </div>
      </Card>

      <Card>
        <h2 className="type-title">HTML and CSS</h2>
        <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
          Paste the template or upload its files. No JavaScript: links that
          point inside the layout (like the nine-card game) become GROS’s
          reviewed card game, and GROS adds the close button, signup form and
          success step.
        </p>
        <div className="mt-[var(--space-5)] grid grid-cols-1 gap-[var(--space-5)] xl:grid-cols-2">
          <div className="flex flex-col gap-[var(--space-2)]">
            <TextArea
              label="HTML"
              rows={16}
              spellCheck={false}
              value={html}
              onChange={(e) => setHtml(e.target.value)}
            />
            <label className="type-caption text-[var(--stone)]">
              Upload an .html file{' '}
              <input
                type="file"
                accept=".html,.htm,text/html"
                onChange={readFile(setHtml)}
                aria-label="Upload an HTML file"
              />
            </label>
          </div>
          <div className="flex flex-col gap-[var(--space-2)]">
            <TextArea
              label="CSS"
              rows={16}
              spellCheck={false}
              value={css}
              onChange={(e) => setCss(e.target.value)}
            />
            <label className="type-caption text-[var(--stone)]">
              Upload a .css file{' '}
              <input
                type="file"
                accept=".css,text/css"
                onChange={readFile(setCss)}
                aria-label="Upload a CSS file"
              />
            </label>
          </div>
        </div>
        <div className="mt-[var(--space-5)] flex flex-wrap items-center gap-[var(--space-3)]">
          <Button
            label={pending ? 'Checking…' : 'Check and preview'}
            disabled={pending || !html.trim()}
            onClick={() => runCheck()}
          />
          <Answer error={answer.error} message={answer.message} />
        </div>
      </Card>

      {check ? (
        <>
          <Card>
            <h2 className="type-title">Check</h2>
            <p className="type-body mt-[var(--space-2)]">{check.interaction}</p>
            {check.issues.length ? (
              <ul
                className="mt-[var(--space-4)] flex flex-col gap-[var(--space-2)]"
                aria-label="What the check found"
              >
                {check.issues.map((i, n) => (
                  <li key={n} className="type-body">
                    <span
                      className={
                        i.severity === 'error'
                          ? 'font-semibold text-[var(--signal-ink)]'
                          : 'font-semibold'
                      }
                    >
                      {i.severity === 'error'
                        ? 'Error'
                        : i.severity === 'warning'
                          ? 'Changed'
                          : 'Note'}
                      :
                    </span>{' '}
                    {i.message}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
                Nothing to fix.
              </p>
            )}
          </Card>

          <Card>
            <h2 className="type-title">Brand mapping</h2>
            <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
              Choose which brand value replaces each colour and text in the
              layout. The structure stays as uploaded.
            </p>
            <div className="mt-[var(--space-5)] grid grid-cols-1 gap-[var(--space-6)] xl:grid-cols-2">
              <div className="flex flex-col gap-[var(--space-3)]">
                <h3 className="type-heading">Colours in the CSS</h3>
                {check.detected.colors.length === 0 ? (
                  <p className="type-body text-[var(--stone)]">
                    No colours found.
                  </p>
                ) : null}
                {check.detected.colors.map((c) => (
                  <div
                    key={c.literal}
                    className="flex items-end gap-[var(--space-3)]"
                  >
                    <span
                      aria-hidden
                      className="mb-[10px] size-[32px] shrink-0 rounded-[var(--radius-sm)] border border-[var(--stone)]"
                      style={{ background: c.literal }}
                    />
                    <Select
                      className="flex-1"
                      label={`${c.literal} (used ${c.count} times)`}
                      value={
                        schema?.colors.find((m) => m.literal === c.literal)
                          ?.slot ?? ''
                      }
                      onChange={(e) => mapColor(c.literal, e.target.value)}
                    >
                      <option value="">Keep as it is</option>
                      {colorSlots.map((s) => (
                        <option key={s} value={s}>
                          {slotLabels[s]}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-[var(--space-3)]">
                <h3 className="type-heading">Text in the layout</h3>
                <p className="type-caption text-[var(--stone)]">
                  An element with this class shows the brand’s text instead of
                  its own. You can also add data-gros-slot=&quot;heading&quot;
                  to an element in the HTML.
                </p>
                {check.detected.classes.slice(0, 40).map((c) => (
                  <Select
                    key={c}
                    label={`.${c}`}
                    value={
                      schema?.texts.find((t) => t.className === c)?.slot ?? ''
                    }
                    onChange={(e) => mapText(c, e.target.value)}
                  >
                    <option value="">Keep its own text</option>
                    {textSlots.map((s) => (
                      <option key={s} value={s}>
                        {slotLabels[s]}
                      </option>
                    ))}
                  </Select>
                ))}
                <Select
                  label="Class the CSS gives the button after the game"
                  hint="GROS adds this class to its own next button so the layout’s styling of it applies."
                  value={schema?.nextClass ?? ''}
                  onChange={(e) =>
                    setSchema({
                      ...(schema ?? { colors: [], texts: [] }),
                      nextClass: e.target.value || null
                    })
                  }
                >
                  <option value="">None</option>
                  {check.detected.classes.map((c) => (
                    <option key={c} value={c}>
                      .{c}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <details className="mt-[var(--space-5)]">
              <summary className="type-body-strong cursor-pointer">
                The mapping as data
              </summary>
              <pre className="mt-[var(--space-3)] overflow-auto rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)] text-[13px]">
                {JSON.stringify(schema, null, 2)}
              </pre>
            </details>
            <div className="mt-[var(--space-5)] flex flex-wrap items-center gap-[var(--space-3)]">
              <Button
                kind="outline"
                label="Apply the mapping"
                disabled={pending || !stale}
                onClick={() => runCheck(schema)}
              />
              {stale ? (
                <p className="type-caption text-[var(--stone)]">
                  Changes are not in the preview yet.
                </p>
              ) : null}
            </div>
          </Card>

          <Card>
            <h2 className="type-title">Preview</h2>
            <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
              With a sample brand and a sample 10% code. Play it as a visitor
              would: nothing is sent.
            </p>
            <div className="mt-[var(--space-4)] flex flex-wrap items-center gap-[var(--space-3)]">
              <Button
                kind="outline"
                size="row"
                label={
                  tryIt ? 'Back to the plain preview' : 'Try it as a visitor'
                }
                aria-pressed={tryIt}
                onClick={() => setTryIt((v) => !v)}
              />
              {tryIt ? (
                <p className="type-caption text-[var(--stone)]">
                  Walk through the popup; the checklist ticks each step as it
                  happens.
                </p>
              ) : null}
            </div>
            <div className="mt-[var(--space-5)]">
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
          </Card>

          <Card>
            <h2 className="type-title">Save</h2>
            <div className="mt-[var(--space-4)] flex flex-col gap-[var(--space-4)]">
              <Field
                label="What changed (optional)"
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-[var(--space-3)]">
                <Button
                  label={
                    template ? 'Save as a new version' : 'Save the template'
                  }
                  disabled={
                    pending || stale || errors > 0 || title.trim().length < 2
                  }
                  onClick={save}
                />
                <p className="type-caption text-[var(--stone)]">
                  {errors > 0
                    ? 'Fix the errors above first.'
                    : stale
                      ? 'Check the latest changes first.'
                      : title.trim().length < 2
                        ? 'Add a title first.'
                        : 'Saved versions are drafts until you publish one.'}
                </p>
              </div>
              <Answer error={answer.error} message={answer.message} />
            </div>
          </Card>
        </>
      ) : null}
    </div>
  )
}
