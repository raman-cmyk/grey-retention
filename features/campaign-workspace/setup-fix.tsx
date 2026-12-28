'use client'

import { FixHere, type FixOption } from '@/features/needs/fix-here'
import { klaviyoMissing } from '@/features/needs/missing'
import { needDefinitions } from '@/features/needs/registry'
import type { SetupNeedKey, SetupInput } from './setup-contract'
import type { SetupProduct } from './setup-defaults'

/**
 * ONB-203: what the campaign setup refuses today (no real Klaviyo, no
 * product GROS can show, a code that ended), with the ways on. Every other
 * choice stays in the setup behind it.
 */
export function SetupFix({
  need,
  message,
  open,
  input,
  products,
  saved,
  change,
  onClose
}: {
  need: SetupNeedKey
  /** The server's own reason, when it refused. */
  message: string
  open: boolean
  input: SetupInput
  /** The products GROS can show now, best sellers first. */
  products: readonly SetupProduct[]
  /** The draft is really stored as it is on screen. */
  saved: boolean
  change: (patch: Partial<SetupInput>) => void
  onClose: () => void
}) {
  const pick = (patch: Partial<SetupInput>) => () => {
    change(patch)
    onClose()
  }
  const view = {
    klaviyo: () => klaviyoView(message),
    product: () => productView(input, products, pick),
    codes: () => codeView(input, message, pick)
  }[need]()
  return (
    <FixHere
      open={open}
      {...view}
      saved={saved ? 'Your campaign is saved' : null}
      onClose={onClose}
    />
  )
}

type View = { title: string; reason: string; options: FixOption[] }
type Pick = (patch: Partial<SetupInput>) => () => void

function klaviyoView(message: string): View {
  const { fix } = klaviyoMissing()
  return {
    title: 'This needs your Klaviyo',
    reason: message,
    options: [
      {
        key: 'connect',
        title: `${fix!.label} Klaviyo`,
        detail: 'Your products and audiences come from there',
        ...fix!
      }
    ]
  }
}

function productView(
  input: SetupInput,
  products: readonly SetupProduct[],
  pick: Pick
): View {
  const kept = input.productIds.filter((id) =>
    products.some((p) => p.id === id)
  )
  const others = products.filter((p) => !kept.includes(p.id)).slice(0, 2)
  const see: FixOption = {
    key: 'products',
    title: 'Look at your products',
    detail: 'See which ones GROS can show',
    ...needDefinitions.product.fix!
  }
  if (others.length)
    return {
      title: 'This email needs another product',
      reason: 'One you chose can’t be shown any more',
      options: [
        ...others.map((p) => ({
          key: p.id,
          title: p.title,
          detail: 'Ready to show',
          label: 'Use it',
          onChoose: pick({ productIds: [...kept, p.id].slice(0, 3) })
        })),
        see
      ]
    }
  return {
    title: 'This email needs a product',
    reason: 'GROS has no product ready to show yet',
    options: [
      see,
      ...(input.mode === 'single'
        ? [
            {
              key: 'sms',
              title: 'Send an SMS instead',
              detail: 'It needs no product',
              label: 'Switch',
              onChoose: pick({ channel: 'sms', reference: null })
            }
          ]
        : [])
    ]
  }
}

function codeView(input: SetupInput, message: string, pick: Pick): View {
  return {
    title: 'This code can’t be used',
    reason: message,
    options: [
      {
        key: 'none',
        title: 'Go on with no offer',
        detail: 'Everything else stays as you chose',
        label: 'Leave it out',
        onChoose: pick({
          offerCode: null,
          referenceOffer: input.mode === 'steal' ? 'none' : undefined
        })
      },
      {
        key: 'codes',
        title: 'Use another code',
        detail: 'Add one that works on that day',
        ...needDefinitions.codes.fix!
      }
    ]
  }
}
