import { expect, it } from 'vitest'
import { classifyFailure, ProviderFault } from './failures'
it('classifies typed unknown outcomes separately from permanent and retryable faults', () => {
  expect(classifyFailure(new ProviderFault('unknown_outcome'))).toBe(
    'unknown_outcome'
  )
  expect(classifyFailure({ status: 429 })).toBe('rate_limit')
  expect(classifyFailure({ status: 401 })).toBe('auth')
  expect(classifyFailure({ status: 503 })).toBe('transient')
  expect(classifyFailure({ code: '23514' })).toBe('validation')
})
