import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { ClosedForm } from '@/features/admin-console/ui'
import { EmailThumb } from '@/features/admin-email-catalog/email-picture'
import { CatalogRefresh } from '@/features/admin-email-catalog/intake-form'
import { cn } from '@/lib/utils'
import {
  addPackEmail,
  movePackEmail,
  removePackEmail,
  saveDesignPack,
  showDesignPack
} from './actions'
import type { AdminPack, LibraryFind } from './data'
import { emailCount, packLimit } from './model'
import { PackUpload } from './upload'

export const packsHref: Route = '/admin/design-packs'
const packHref = (id: string) => `${packsHref}/${id}` as Route

function Shown({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        'gros-status inline-flex shrink-0 items-center rounded-[var(--radius-pill)]',
        on
          ? 'bg-[var(--lime-soft)] text-[var(--forest)]'
          : 'bg-[var(--mist)] text-[var(--ink)]'
      )}
    >
      {on ? 'Shown to stores' : 'Hidden'}
    </span>
  )
}

function PackFields({ pack }: { pack?: AdminPack }) {
  return (
    <div className="grid w-full max-w-[640px] gap-[var(--space-4)]">
      <Field
        label="Name"
        name="name"
        required
        maxLength={60}
        defaultValue={pack?.name}
        placeholder="Soft and minimal"
      />
      <Field
        label="Which brands it suits"
        name="note"
        maxLength={140}
        defaultValue={pack?.note}
        placeholder="Skincare and wellness, calm and light"
      />
    </div>
  )
}

/** PACK-001: every design pack, and New pack. */
export function AdminPackList({
  packs,
  canEdit
}: {
  packs: AdminPack[]
  canEdit: boolean
}) {
  return (
    <Card label="Design packs">
      <div className="flex flex-col gap-[var(--space-6)]">
        {canEdit ? (
          <ClosedForm label="New pack" kind="main">
            <ActionButton action={saveDesignPack} label="Make the pack">
              <PackFields />
            </ActionButton>
          </ClosedForm>
        ) : null}
        {packs.length ? (
          <ul className="gros-rows flex flex-col">
            {packs.map((pack) => (
              <li
                key={pack.id}
                className="gros-row flex flex-wrap items-center gap-[var(--space-4)] rounded-[var(--radius-md)]"
              >
                <span
                  aria-hidden
                  className="h-[80px] w-[60px] shrink-0 overflow-hidden rounded-[var(--radius-md)]"
                >
                  <EmailThumb
                    card={
                      pack.emails[0] ?? {
                        title: pack.name,
                        thumb: null,
                        htmlPreview: null
                      }
                    }
                    eager={false}
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="type-body-strong break-words">{pack.name}</h2>
                  <p className="type-caption text-[var(--stone)]">
                    {emailCount(pack.emails.length)}
                  </p>
                </div>
                <Shown on={pack.published} />
                <ButtonLink
                  href={packHref(pack.id)}
                  label="Open"
                  spoken={`Open: ${pack.name}`}
                  kind="outline"
                  size="row"
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-body text-[var(--stone)]">No design packs yet</p>
        )}
      </div>
    </Card>
  )
}

const grid =
  'grid grid-cols-2 gap-x-[var(--space-5)] gap-y-[var(--space-7)] md:grid-cols-3 xl:grid-cols-5'

/** One pack: its emails in order, more from files or the library, Show. */
export function AdminPackEditor({
  pack,
  canEdit,
  query,
  found
}: {
  pack: AdminPack
  canEdit: boolean
  query: string
  /** What the search found; null when it did not run or failed. */
  found: LibraryFind[] | null
}) {
  const room = packLimit - pack.emails.length
  return (
    <>
      <CatalogRefresh active={pack.emails.some((e) => e.waiting)} />
      <Card label={pack.name}>
        <ActionAnswers>
          <div className="flex flex-col gap-[var(--space-6)]">
            <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-[var(--space-3)]">
                  <h2 className="type-title break-words">{pack.name}</h2>
                  <Shown on={pack.published} />
                </div>
                <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
                  {[pack.note, `${pack.emails.length} of ${packLimit} emails`]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-[var(--space-3)]">
                <ButtonLink
                  href={packsHref}
                  label="All packs"
                  kind="quiet"
                  size="row"
                />
                {canEdit ? (
                  <ActionButton
                    action={showDesignPack}
                    label={
                      pack.published ? 'Hide from stores' : 'Show to stores'
                    }
                    kind={pack.published ? 'outline' : 'lime'}
                    size="row"
                    fields={{
                      pack: pack.id,
                      show: pack.published ? 'no' : 'yes'
                    }}
                  />
                ) : null}
              </div>
            </div>
            {canEdit ? (
              <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
                <PackUpload pack={pack.id} room={room} />
                <ClosedForm label="Change the name">
                  <ActionButton
                    action={saveDesignPack}
                    label="Save"
                    fields={{ pack: pack.id }}
                  >
                    <PackFields pack={pack} />
                  </ActionButton>
                </ClosedForm>
              </div>
            ) : null}
            {pack.emails.length ? (
              <ol aria-label="Emails in this pack" className={grid}>
                {pack.emails.map((email, i) => (
                  <li key={email.id} className="flex min-w-0 flex-col gap-2">
                    <span className="rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-2)]">
                      <EmailThumb card={email} eager={i < 5} />
                    </span>
                    <h3 className="type-body-strong line-clamp-2 break-words">
                      {email.title}
                    </h3>
                    {email.problem ? (
                      <p
                        className={cn(
                          'type-caption',
                          email.waiting
                            ? 'text-[var(--stone)]'
                            : 'text-[var(--signal-ink)]'
                        )}
                      >
                        {email.problem}
                      </p>
                    ) : null}
                    {canEdit ? (
                      <div className="mt-auto flex flex-wrap items-center">
                        {i ? (
                          <ActionButton
                            action={movePackEmail}
                            label="Move up"
                            spokenLabel={email.title}
                            kind="quiet"
                            size="row"
                            fields={{ pack: pack.id, email: email.id }}
                          />
                        ) : null}
                        <ActionButton
                          action={removePackEmail}
                          label="Remove"
                          spokenLabel={email.title}
                          kind="quiet"
                          size="row"
                          fields={{ pack: pack.id, email: email.id }}
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        </ActionAnswers>
      </Card>
      {canEdit && room > 0 ? (
        <Card label="Add from the Email library">
          <ActionAnswers first>
            <div className="flex flex-col gap-[var(--space-6)]">
              <form
                action={packHref(pack.id)}
                className="flex flex-wrap items-end gap-[var(--space-3)]"
              >
                <Field
                  label="Add from the Email library"
                  type="search"
                  name="q"
                  defaultValue={query}
                  placeholder="Skincare welcome"
                  className="min-w-0 flex-1"
                />
                <button
                  type="submit"
                  className="gros-button-outline type-body-strong inline-flex h-[var(--control-md)] cursor-pointer items-center rounded-[var(--radius-pill)] bg-[var(--white)] px-[var(--space-7)] text-[var(--forest)]"
                >
                  Search
                </button>
              </form>
              {found?.length ? (
                <ul aria-label="Found in the Email library" className={grid}>
                  {found.map((email) => (
                    <li key={email.id} className="flex min-w-0 flex-col gap-2">
                      <span className="rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-2)]">
                        <EmailThumb card={email} eager={false} />
                      </span>
                      <h3 className="type-body-strong line-clamp-2 break-words">
                        {email.title}
                      </h3>
                      <div className="mt-auto">
                        <ActionButton
                          action={addPackEmail}
                          label="Add"
                          spokenLabel={email.title}
                          kind="outline"
                          size="row"
                          fields={{ pack: pack.id, email: email.id }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : query ? (
                <p className="type-body text-[var(--stone)]">
                  {found
                    ? 'No more emails match'
                    : 'The library could not be searched. Try again.'}
                </p>
              ) : null}
            </div>
          </ActionAnswers>
        </Card>
      ) : null}
    </>
  )
}
