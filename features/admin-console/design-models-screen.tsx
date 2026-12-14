import { ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import {
  designModelOptions,
  designReasoning,
  designSteps,
  designStepWords,
  reasoningWords
} from '@/features/ai/design-models'
import { setDesignAllowance, setDesignStepModel } from './design-model-actions'
import type { DesignModelSettings } from './design-models-data'
import { AdminTable, ClosedForm, Two } from './ui'
import { dollars } from './money'

const selectClass =
  'type-body h-[var(--control-sm)] w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] text-[var(--ink)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none'

const sourceWords = {
  admin: 'Chosen here',
  setting: 'From a Vercel setting',
  default: 'Default'
} as const

/**
 * PHOTO-TAG-001 (owner request, 15 Dec 2026): which model, and how much
 * thinking, each design step uses, and how much one design may spend.
 * Everyone on the admin team sees it; super admins change it.
 */
export function DesignModelsCard({
  settings,
  isSuper
}: {
  settings: DesignModelSettings | null
  isSuper: boolean
}) {
  if (!settings)
    return (
      <Card label="Design models">
        <div className="flex flex-col gap-[var(--space-4)]">
          <h2 className="type-heading">Design models</h2>
          <p className="type-body text-[var(--stone)]">
            The design model settings could not be read just now.
          </p>
        </div>
      </Card>
    )
  const options = designModelOptions()
  return (
    <Card label="Design models">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">Design models</h2>
          <p className="type-body text-[var(--stone)]">
            Each step that looks at pictures runs on a Gemini model. Stronger
            models design better and cost more; one design never spends more
            than its allowance.
          </p>
        </div>
        <AdminTable
          label="Design models"
          empty="No design steps."
          columns={[
            { label: 'Step', width: 'minmax(0,2fr)' },
            { label: 'Model', width: 'minmax(0,2fr)' },
            { label: 'Thinking' },
            ...(isSuper ? [{ label: 'Change', width: 'minmax(0,3fr)' }] : [])
          ]}
          rows={designSteps.map((step) => {
            const choice = settings.choices[step]
            const words = designStepWords[step]
            return {
              key: step,
              cells: [
                <Two key="step" main={words.label} sub={words.does} />,
                <Two
                  key="model"
                  main={choice.model}
                  sub={sourceWords[choice.source]}
                />,
                <span key="thinking" className="type-body">
                  {reasoningWords[choice.reasoning]}
                </span>,
                ...(isSuper
                  ? [
                      <ClosedForm key="change" label="Change">
                        <ActionButton
                          action={setDesignStepModel}
                          label="Save"
                          fields={{ step }}
                        >
                          <label className="flex flex-col gap-[var(--space-2)]">
                            <span className="gros-field-label">Model</span>
                            <select
                              name="model"
                              defaultValue={
                                choice.source === 'admin'
                                  ? choice.model
                                  : 'default'
                              }
                              className={selectClass}
                            >
                              <option value="default">Default</option>
                              {options.map((o) => (
                                <option key={o.model} value={o.model}>
                                  {o.model} · ${o.inputPerMillion} in / $
                                  {o.outputPerMillion} out per million
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex flex-col gap-[var(--space-2)]">
                            <span className="gros-field-label">Thinking</span>
                            <select
                              name="reasoning"
                              defaultValue={choice.reasoning}
                              className={selectClass}
                            >
                              {designReasoning.map((r) => (
                                <option key={r} value={r}>
                                  {reasoningWords[r]}
                                </option>
                              ))}
                            </select>
                          </label>
                          <Field label="Why" name="reason" required />
                        </ActionButton>
                      </ClosedForm>
                    ]
                  : [])
              ]
            }
          })}
        />
        <div className="flex flex-wrap items-end justify-between gap-[var(--space-4)]">
          <Two
            main={`One design may spend up to ${dollars(settings.allowanceMicro)}`}
            sub="Across its build, its one correction, the phone check and retries. Each store’s own daily and monthly AI limits still apply."
          />
          {isSuper ? (
            <ClosedForm label="Change the allowance">
              <ActionButton action={setDesignAllowance} label="Save allowance">
                <Field
                  label="Allowance in US dollars"
                  name="dollars"
                  inputMode="decimal"
                  defaultValue={(settings.allowanceMicro / 1_000_000).toFixed(
                    2
                  )}
                  required
                />
                <Field label="Why" name="reason" required />
              </ActionButton>
            </ClosedForm>
          ) : null}
        </div>
      </div>
    </Card>
  )
}
