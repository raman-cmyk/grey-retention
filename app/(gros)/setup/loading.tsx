import { LoadingSignal } from '@/components/gros/loading-signal'
import { setupSteps } from '@/features/brand/onboarding/flow-model'
import { SetupFrame } from '@/features/brand/onboarding/setup-frame'

/**
 * Setup is opening (UI-LOAD): no second `<main>` while the page streams in,
 * so not the focused shell, whose right side is the page's one `main`.
 */
export default function SetupLoading() {
  return (
    <SetupFrame steps={setupSteps} current={-1} pending>
      <LoadingSignal words="Opening setup" compact />
    </SetupFrame>
  )
}
