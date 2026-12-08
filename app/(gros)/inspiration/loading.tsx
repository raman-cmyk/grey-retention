import { LoadingPage } from '@/components/gros/nav'

/** Competitors is opening: the bar at once, the cards when read. */
export default function InspirationLoading() {
  return (
    <LoadingPage
      current="inspiration"
      title="Competitors"
      words="Opening Competitors"
    />
  )
}
