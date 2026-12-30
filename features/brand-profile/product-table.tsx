import type { KnownProduct } from './known'
import { number, Picture } from './parts'
import { ProductButtons } from './product-buttons'

function Thumb({ product }: { product: KnownProduct }) {
  return (
    <span className="block size-12 overflow-hidden rounded-[var(--radius-sm)] bg-[var(--mist)]">
      {product.image ? (
        <Picture image={{ url: product.image, alt: '' }} />
      ) : null}
    </span>
  )
}

const cell = 'type-body py-[var(--space-3)] align-middle'
const head = 'type-label pb-[var(--space-3)] text-[var(--stone)] font-normal'

/** Why no email shows a product, in the owner's words. */
const hiddenWords = (reason: string | null) =>
  reason === 'owner_hidden'
    ? 'Hidden by you'
    : reason === 'no_image'
      ? 'Not in emails: no photo'
      : reason
        ? 'Not used in emails'
        : ''

export function ProductTable({
  products,
  label,
  owner
}: {
  products: readonly KnownProduct[]
  label: string
  /** The owner pushes a product first or hides it (UI-BRAND-9). */
  owner: boolean
}) {
  return (
    <table aria-label={label} className="w-full table-fixed border-collapse">
      <colgroup>
        <col className="w-[64px]" />
        <col />
        <col className="w-[120px]" />
        <col className="w-[130px]" />
        <col className="w-[130px]" />
        <col className="w-[110px]" />
        {owner ? <col className="w-[210px]" /> : null}
      </colgroup>
      <thead>
        <tr>
          <th scope="col" className={head}>
            <span className="sr-only">Picture</span>
          </th>
          <th scope="col" className={`${head} text-left`}>
            Product
          </th>
          <th scope="col" className={`${head} text-right`}>
            Price
          </th>
          <th scope="col" className={`${head} text-right`}>
            Sold, 30 days
          </th>
          <th scope="col" className={`${head} text-right`}>
            Sold, 90 days
          </th>
          <th scope="col" className={`${head} text-right`}>
            In stock
          </th>
          {owner ? (
            <th scope="col" className={head}>
              <span className="sr-only">Your choice</span>
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {products.map((p) => (
          <tr
            key={p.id}
            className={p.hiddenReason === 'owner_hidden' ? 'opacity-60' : ''}
          >
            <td className={cell}>
              <Thumb product={p} />
            </td>
            <td className={`${cell} pr-[var(--space-6)]`}>
              <p className="type-body-strong truncate">{p.title}</p>
              <p className="type-caption truncate text-[var(--stone)]">
                {[
                  p.pushedFirst ? 'Pushed first by you' : '',
                  p.rank ? `Best seller ${p.rank}` : '',
                  p.newArrival ? 'New' : '',
                  hiddenWords(p.hiddenReason)
                ]
                  .filter(Boolean)
                  .join(' · ') || ' '}
              </p>
            </td>
            <td className={`${cell} text-right tabular-nums`}>{p.price}</td>
            <td className={`${cell} text-right tabular-nums`}>
              {number(p.sold30)}
            </td>
            <td className={`${cell} text-right tabular-nums`}>
              {number(p.sold90)}
            </td>
            <td
              className={`${cell} text-right tabular-nums ${p.stock === null ? 'text-[var(--stone)]' : ''}`}
            >
              {p.stock === null ? 'Unknown' : number(p.stock)}
            </td>
            {owner ? (
              <td className={cell}>
                <ProductButtons
                  id={p.id}
                  title={p.title}
                  state={
                    p.hiddenReason === 'owner_hidden'
                      ? 'hidden'
                      : p.pushedFirst
                        ? 'first'
                        : p.hiddenReason
                          ? 'blocked'
                          : 'normal'
                  }
                />
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
