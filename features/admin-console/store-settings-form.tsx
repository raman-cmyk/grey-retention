import { ActionButton } from '@/components/gros/action'
import { Field } from '@/components/gros/input'
import { SelectField } from '@/features/admin/fields'
import { updateStore } from './actions'
import type { StoreRow } from './data'

export function StoreSettingsForm({
  store
}: {
  store: Pick<StoreRow, 'id' | 'name' | 'timezone' | 'status'>
}) {
  return (
    <ActionButton
      action={updateStore}
      label="Save store"
      fields={{ store: store.id }}
    >
      <div
        key={JSON.stringify([
          store.id,
          store.name,
          store.timezone,
          store.status
        ])}
        className="flex flex-col gap-[var(--space-4)]"
      >
        {' '}
        <Field
          label="Store name"
          name="name"
          defaultValue={store.name}
          required
          maxLength={120}
        />
        <Field
          label="Time zone"
          name="timezone"
          defaultValue={store.timezone}
          required
        />
        <SelectField
          label="State"
          name="status"
          defaultValue={store.status}
          options={[
            { value: 'active', label: 'Active' },
            {
              value: 'paused',
              label: 'Paused: its people cannot open it'
            }
          ]}
        />
      </div>{' '}
    </ActionButton>
  )
}
