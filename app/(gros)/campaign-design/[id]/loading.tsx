import { LoadingPage } from '@/components/gros/nav'

/** A reference-design campaign is opening: the bar at once, then the work. */
export default function CampaignDesignLoading() {
  return (
    <LoadingPage
      current="plan"
      title="Campaign design"
      words="Opening this campaign design"
    />
  )
}
