import { ButtonLink } from '@/components/gros/button'
import { stealCampaignHref } from '@/features/campaign-workspace/creation'

export function UseReferenceDesign({ id }: { id: string }) {
  return (
    <ButtonLink
      href={stealCampaignHref(id)}
      label="Use this design"
      size="row"
    />
  )
}
