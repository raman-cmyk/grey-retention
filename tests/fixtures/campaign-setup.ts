import type { SetupInput } from '@/features/campaign-workspace/setup-contract'
export const setupFixture: SetupInput = {
  mode: 'single',
  title: 'Product launch',
  brief: 'Introduce our new product.',
  date: '2027-02-01',
  time: '10:00',
  channel: 'email_design',
  playbook: null,
  intensity: 'balanced',
  productIds: ['one'],
  audience: 'Engaged90',
  offerCode: null,
  reference: null,
  references: {},
  skipped: []
}
