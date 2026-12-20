'use client'
import { useRouter } from 'next/navigation'
import { AppPage } from '@/components/gros/nav'
import { ReferenceCampaignModal } from './campaign-modal'
export function ReferenceCampaignPage({ id }: { id: string }) {
  const router = useRouter()
  return (
    <AppPage current="plan" title="Campaign design">
      <ReferenceCampaignModal
        campaignId={id}
        appearance="campaigns"
        onClose={() => router.push('/plan')}
      />
    </AppPage>
  )
}
