import { Card } from '@/components/gros/card'
import type { FooterBrandView } from './data'
import { FooterPicker } from './picker'

/** The footer every email ends with, on Brand's Look (GROS-FOOTER-001). */
export function BrandFooterCard({
  view,
  owner
}: {
  view: FooterBrandView | null
  owner: boolean
}) {
  return (
    <Card label="Email footer">
      <div className="flex flex-col gap-4">
        <h2 className="type-heading">Email footer</h2>
        {view ? (
          <FooterPicker view={view} owner={owner} from="brand" />
        ) : (
          <p className="type-body text-[var(--stone)]">
            Your email footer could not be read just now.
          </p>
        )}
      </div>
    </Card>
  )
}
