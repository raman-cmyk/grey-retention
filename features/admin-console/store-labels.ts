export const klaviyoWords = (k: 'active' | 'revoked' | null) =>
  k === 'active'
    ? 'Key saved'
    : k === 'revoked'
      ? 'Key removed'
      : 'Not connected'
export const onboardingWords: Record<string, string> = {
  pending: 'Setup not started',
  in_progress: 'Setting up',
  complete: 'Set up'
}
