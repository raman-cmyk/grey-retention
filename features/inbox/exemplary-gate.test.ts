// @vitest-environment node
import { generateKeyPairSync } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const service = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/service', () => ({ createServiceClient: service }))
import { observerSelection } from './observer-sheet'
import { observerAllowed } from './observer-access'
import { manualSubscriptions } from './manual-subscriptions'

const manualHeader = [
  'Website',
  'Open site',
  'Batch',
  'Operator code',
  'Outcome',
  'Notes',
  'Date (Nepal)',
  'Brand domain',
  'Sender domains',
  'Queue check',
  'Brand fit'
]
const manualRow = (rating: string) => [
  'Northwind',
  '',
  '',
  '',
  'Subscribed',
  '',
  '',
  'northwind.example',
  '',
  '',
  rating
]
const emailHeader = Array<string>(22).fill('')
for (const [i, name] of [
  [0, 'Email ID'],
  [1, 'Brand ID'],
  [2, 'Domain'],
  [6, 'Audit alias'],
  [7, 'Gmail message ID'],
  [8, 'RFC822 Message-ID'],
  [12, 'Human rating'],
  [13, 'Reviewer'],
  [21, 'Schema version']
] as const)
  emailHeader[i] = name
const brandHeader = [
  'Brand ID',
  'Domain',
  'Brand rating',
  'Reviewer',
  '',
  '',
  '',
  '',
  'Schema version'
]
const manualUser = 'manual-capture@gmail.com'

function sheetSource() {
  let rating = 'Exemplary emails'
  let sharedAlias = false
  let missingColumn = false
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  })
  const request = vi.fn(async (url: string | URL | Request) => {
    if (String(url).includes('oauth2.'))
      return Response.json({ access_token: 'fixture-token' })
    if (!String(url).includes('/values:batchGet'))
      return Response.json({
        sheets: [
          {
            properties: {
              title: 'Email review',
              gridProperties: { rowCount: 10, columnCount: 22 }
            }
          },
          {
            properties: {
              title: 'Brand ratings',
              gridProperties: { rowCount: 10, columnCount: 9 }
            }
          },
          {
            properties: {
              title: 'Manual signup',
              gridProperties: { rowCount: 10, columnCount: 11 }
            }
          }
        ]
      })
    const email = Array<string>(22).fill('')
    email[0] = 'old-email'
    email[1] = 'old-brand'
    email[2] = 'northwind.example'
    email[4] = 'news@northwind.example'
    email[6] = sharedAlias
      ? manualUser
      : 'old-capture+greyobserver-123@gmail.com'
    email[7] = '2a'
    email[21] = 'observer-email-review-v1'
    return Response.json({
      valueRanges: [
        { values: [emailHeader, email] },
        {
          values: [
            brandHeader,
            [
              'old-brand',
              'northwind.example',
              'Exemplary',
              'Reviewer',
              '',
              '',
              '',
              '',
              'observer-brand-review-v1'
            ]
          ]
        },
        {
          values: [
            missingColumn ? manualHeader.slice(0, 10) : manualHeader,
            manualRow(rating)
          ]
        }
      ]
    })
  })
  const source = observerSelection(
    {
      OBSERVER_SPREADSHEET_ID: 'fixture-sheet',
      OBSERVER_SHEETS_SERVICE_ACCOUNT: JSON.stringify({
        client_email: 'fixture@example.iam.gserviceaccount.com',
        private_key: privateKey
      }),
      INBOX_MANUAL_IMAP_USER: manualUser
    },
    request as typeof fetch
  )
  return {
    source,
    grade: (value: string) => {
      rating = value
    },
    useSharedAlias: () => {
      sharedAlias = true
    },
    removeApprovalColumn: () => {
      missingColumn = true
    }
  }
}

afterEach(() => vi.clearAllMocks())
describe('Sheet Exemplary gate across intake, display and reuse', () => {
  it('uses the current manual grade instead of falling back to stale legacy Exemplary approval', async () => {
    const fixture = sheetSource()
    const approved = await fixture.source.readCatalog()
    expect(approved.brands).toHaveLength(1)
    expect(approved.emails).toHaveLength(1)
    for (const rating of ['Decent emails', 'Should outreach', '']) {
      fixture.grade(rating)
      expect(await fixture.source.readCatalog()).toEqual({
        brands: [],
        emails: [],
        manual: []
      })
    }
    fixture.grade('Exemplary emails')
    expect((await fixture.source.readCatalog()).emails).toHaveLength(1)
  })
  it('also gates old shared-inbox review rows by the current manual approval', async () => {
    const fixture = sheetSource()
    fixture.useSharedAlias()
    expect(await fixture.source.read()).toHaveLength(1)
    fixture.grade('Should outreach')
    expect(await fixture.source.read()).toEqual([])
    fixture.grade('')
    expect(await fixture.source.read()).toEqual([])
  })
  it('fails closed when the required quality column is absent', async () => {
    const fixture = sheetSource()
    fixture.removeApprovalColumn()
    await expect(fixture.source.readCatalog()).rejects.toThrow(
      'manual_signup_schema_invalid'
    )
  })
  it.each(['manual', 'history'])(
    'hides previously imported %s originals and restores eligibility only after explicit promotion',
    async (prefix) => {
      let rating = 'Exemplary emails'
      service.mockReturnValue({
        from: (table: string) => ({
          select: () => ({
            in: async () => ({
              error: null,
              data:
                table === 'inbox_messages'
                  ? [
                      {
                        id: 'stored-original',
                        transport_id: `observer:${prefix}-2a`,
                        capture_id: 'capture',
                        from_address: 'news@northwind.example'
                      }
                    ]
                  : [{ id: 'capture', domain: 'northwind.example' }]
            })
          })
        })
      })
      const rows = [
        {
          id: 'stored-email',
          inbox_message_id: 'stored-original',
          synthetic: false
        }
      ]
      const source = {
        read: async () => [],
        readCatalog: async () => {
          const manual = manualSubscriptions([manualHeader, manualRow(rating)])
          return { emails: [], brands: manual, manual }
        }
      }
      expect(await observerAllowed(rows, source)).toEqual(rows)
      for (const grade of ['Decent emails', 'Should outreach', '']) {
        rating = grade
        expect(await observerAllowed(rows, source)).toEqual([])
      }
      rating = 'Exemplary emails'
      expect(await observerAllowed(rows, source)).toEqual(rows)
    }
  )
})
