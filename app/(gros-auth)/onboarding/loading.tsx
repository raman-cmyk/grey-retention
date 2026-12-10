import { accountSteps } from '@/components/auth/auth-feedback'
import { LoadingSignal } from '@/components/gros/loading-signal'
import { SetupFrame } from '@/features/brand/onboarding/setup-frame'

export default function WorkspaceLoading() {
  return (
    <SetupFrame steps={accountSteps} current={1} pending>
      <LoadingSignal words="Opening workspace" compact />
    </SetupFrame>
  )
}
