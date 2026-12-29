import { Check, Package } from 'lucide-react'
import type { SetupProduct } from './setup-defaults'

/** One of the store's own products, with its photo, to pick or drop. */
export function ProductTile({
  product,
  on,
  disabled,
  choose
}: {
  product: SetupProduct
  on: boolean
  disabled: boolean
  choose: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={choose}
    >
      <span className="sequence-product-photo" aria-hidden="true">
        {product.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- the store's own catalog photo
          <img src={product.image} alt="" loading="lazy" />
        ) : (
          <Package size={20} />
        )}
      </span>
      <span className="sequence-product-title">{product.title}</span>
      {on ? <Check size={16} aria-hidden="true" /> : null}
    </button>
  )
}
