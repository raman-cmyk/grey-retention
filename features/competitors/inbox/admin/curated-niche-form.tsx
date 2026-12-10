'use client'
import { useActionState } from 'react'
import { buttonClasses } from '@/components/gros/button'
import {
  industries,
  industryName
} from '@/features/competitors/intelligence/taxonomy'
import type { CuratedBrand } from './curated-model'
import { saveCuratedNiche } from './curated-actions'

export function CuratedNicheForm({ brand }: { brand: CuratedBrand }) {
  const [answer, action, pending] = useActionState(saveCuratedNiche, {})
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="brand" value={brand.id} />
      <div className="flex items-center gap-2">
        <select
          aria-label={`Niche for ${brand.name}`}
          name="niche"
          required
          defaultValue={brand.niche ?? ''}
          disabled={pending}
          className="type-body min-h-11 min-w-44 rounded-[var(--radius-md)] bg-[var(--mist)] px-3 text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--forest)]"
        >
          <option value="" disabled>
            Choose a niche
          </option>
          {industries.map((i) => (
            <option key={i} value={i}>
              {industryName(i)}
            </option>
          ))}
        </select>
        <button
          aria-label={`Save niche: ${brand.name}`}
          className={buttonClasses('quiet', 'row')}
          type="submit"
          disabled={pending}
        >
          {pending ? 'Saving…' : 'Save'}
        </button>
      </div>
      <p
        aria-live="polite"
        className={`type-caption empty:hidden ${answer.error ? 'text-[var(--signal-ink)]' : 'text-[var(--stone)]'}`}
      >
        {answer.error ?? answer.message ?? ''}
      </p>
    </form>
  )
}
