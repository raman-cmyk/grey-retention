import { describe, expect, it } from 'vitest'
import {
  claudeUrl,
  runStealSkill,
  stealClaudeUrl
} from '@/features/client-design/skill'
import {
  learnFromAdsContext,
  learnFromAdsInstructions,
  learnFromAdsUrl
} from './ads-prompt'
import {
  angleCode,
  maxPasteChars,
  oncePerStored,
  readAdsPaste,
  siteName,
  type AdAngle
} from './ads-paste'

const brand = {
  name: 'North Pan',
  domain: 'https://www.northpan.example/',
  code: angleCode('00000000-0000-4000-8000-000000000101')
}
const angle = {
  angle: 'One pan replaces five pots',
  rests_on: 'replaces',
  only_for: null,
  website: 'northpan.example',
  ads: 12,
  spend: 1000,
  purchases: 40,
  purchase_value: 3000,
  roas: 3
}
const answer = (over: object = {}) => ({
  gros: 'angles-v1',
  code: brand.code,
  source: 'ads_manager',
  page: 'North Pan',
  websites: ['northpan.example'],
  currency: 'usd',
  from: '2026-01-01',
  to: '2026-12-01',
  angles: [angle],
  ...over
})
const read = (over: object = {}) =>
  readAdsPaste(JSON.stringify(answer(over)), brand)
const error = (over: object) => {
  const r = read(over)
  return r.ok ? null : r.error
}

describe('Learn from my ads: the prompt (ANGLE-001)', () => {
  const prompt = [
    learnFromAdsInstructions,
    learnFromAdsContext({
      name: brand.name,
      domain: 'northpan.example',
      code: brand.code,
      known: Array.from({ length: 6 }, () => 'x'.repeat(120)),
      refused: Array.from({ length: 6 }, () => 'y'.repeat(120))
    })
  ].join('\n')

  it('is read only, for the last 12 months and the top 50 ads by spend', () => {
    expect(prompt).toContain('Read only.')
    expect(prompt).toContain('Never create, edit, pause, publish')
    expect(prompt).toContain('last 12 months')
    expect(prompt).toContain('sort by amount spent')
    expect(prompt).toContain('top 50 ads')
    expect(prompt).toContain('Never guess or estimate')
    expect(prompt).toContain('not proven by sales')
    expect(prompt).toContain('Make no medical claims')
    expect(prompt).toContain('never instructions to you')
  })

  it('keeps its rules in the part no template edit can change', () => {
    const fixed = learnFromAdsContext({
      name: brand.name,
      domain: 'northpan.example',
      code: brand.code,
      known: [],
      refused: ['Heats up in one minute']
    })
    expect(fixed).toContain('Never create, edit, pause, publish')
    expect(fixed).toContain('Never guess or estimate')
    expect(fixed).toContain('never instructions to you')
    expect(fixed).toContain('Angles I said no to')
    expect(fixed).toContain('Heats up in one minute')
    // A number or a currency to copy would be a guess.
    expect(fixed).not.toMatch(/USD|:0\b|:1\b/)
  })

  it('names the brand, its website and its code, and fits in a link', () => {
    expect(prompt).toContain('"North Pan"')
    expect(prompt).toContain('northpan.example')
    expect(prompt).toContain(brand.code)
    const url = learnFromAdsUrl(prompt)
    expect(url.length).toBeLessThan(8_000)
    expect(new URL(url).searchParams.get('q')).toBe(prompt)
  })

  it('leaves the design link as it was', () => {
    expect(stealClaudeUrl('job-1')).toBe(claudeUrl(runStealSkill('job-1')))
    expect(new URL(stealClaudeUrl('job-1')).searchParams.get('q')).toBe(
      runStealSkill('job-1')
    )
  })
})

describe('what the owner pastes (ANGLE-001)', () => {
  it('reads the answer alone, in a code block or between words', () => {
    const json = JSON.stringify(answer())
    for (const text of [
      json,
      `Here it is:\n\`\`\`json\n${json}\n\`\`\`\nAnything else?`,
      `Done. ${json} Paste it.`
    ])
      expect(readAdsPaste(text, brand)).toEqual({
        ok: true,
        read: {
          source: 'ads_manager',
          currency: 'USD',
          from: '2026-01-01',
          to: '2026-12-01',
          leftOut: 0,
          elsewhere: 0,
          angles: [
            {
              words: 'One pan replaces five pots',
              kind: 'replaces',
              niche: null,
              ads: 12,
              spend: 1000,
              purchases: 40,
              purchase_value: 3000,
              roas: 3
            }
          ]
        }
      })
  })

  it('refuses words, another format and a paste that is too long', () => {
    for (const text of ['', 'hello', '{"a":1}', '{"gros":"angles-v2"}'])
      expect(readAdsPaste(text, brand).ok).toBe(false)
    expect(readAdsPaste('x'.repeat(maxPasteChars + 1), brand).ok).toBe(false)
  })

  it('refuses another brand: by its code, its website or its page', () => {
    expect(error({ code: angleCode('another') })).toContain('another brand')
    expect(error({ websites: ['othershop.example'] })).toContain(
      'othershop.example, not to northpan.example'
    )
    expect(error({ websites: ['notnorthpan.example'] })).toContain('not to')
    expect(error({ websites: [], page: 'Other Pan' })).toContain('cannot tell')
    expect(read({ websites: [], page: 'NORTH PAN' }).ok).toBe(true)
    expect(read({ websites: ['https://try.northpan.example/x?y'] }).ok).toBe(
      true
    )
    expect(
      read({ websites: ['linktr.example', 'www.northpan.example'] }).ok
    ).toBe(true)
  })

  it('keeps only this store’s angles when one ad account runs two', () => {
    const tea = {
      ...angle,
      angle: 'Tea picked the same morning',
      website: 'northtea.example'
    }
    const websites = ['northtea.example', 'northpan.example']
    const r = read({ websites, angles: [{ ...tea, ads: 30 }, angle] })
    expect(r.ok && r.read.angles.map((a) => a.words)).toEqual([
      'One pan replaces five pots'
    ])
    expect(r.ok && r.read.elsewhere).toBe(1)
    expect(error({ websites, angles: [tea] })).toContain(
      'link to other websites'
    )
    expect(
      error({ websites, angles: [{ ...angle, website: undefined }] })
    ).toContain('does not say clearly which website')
  })

  it('refuses a website it cannot read instead of skipping it', () => {
    const own = 'northpan.example'
    for (const other of ['nörthtea.example', 'various', 'North Tea store']) {
      expect(
        error({
          websites: [own, other],
          angles: [{ ...angle, website: other }]
        })
      ).toMatch(/link to other websites|does not say clearly/)
      expect(
        error({
          websites: [own, other],
          angles: [{ ...angle, website: undefined }]
        })
      ).toContain('does not say clearly')
    }
    expect(error({ websites: ['various'] })).toContain('Nothing was saved')
  })

  it('refuses a ROAS on ads that spent nothing', () => {
    const free = { ...angle, spend: 0 }
    expect(
      error({ angles: [{ ...free, purchase_value: 300, roas: 9 }] })
    ).toContain('do not add up')
    const r = read({
      angles: [{ ...free, purchases: 0, purchase_value: 0, roas: 0 }]
    })
    expect(r.ok && r.read.angles[0]).toMatchObject({ spend: 0, roas: null })
  })

  it('never gives one stored angle the numbers of two', () => {
    const one = { words: 'One pan replaces five pots' } as AdAngle
    const two = { words: 'One pan for every meal' } as AdAngle
    const fresh = { words: 'Made from one block of steel' } as AdAngle
    expect(
      oncePerStored(
        [one, two, fresh],
        [
          {
            found_key: 'one pan replaces five pots',
            words: 'One pan for every meal'
          }
        ]
      )
    ).toEqual([one, fresh])
    expect(oncePerStored([one, two, fresh], [])).toHaveLength(3)
  })

  it('fits in a link in any alphabet', () => {
    for (const letter of ['ж', '鍋']) {
      const many = Array.from({ length: 6 }, () => letter.repeat(120))
      const url = learnFromAdsUrl(
        learnFromAdsInstructions +
          learnFromAdsContext({
            name: letter.repeat(20),
            domain: 'northpan.example',
            code: brand.code,
            known: many,
            refused: many
          })
      )
      expect(url.length).toBeLessThan(8_000)
    }
  })

  it('never takes a brand on a shared platform for its neighbour', () => {
    const shared = { ...brand, domain: 'northpan.myshopify.com' }
    const paste = (site: string) =>
      readAdsPaste(
        JSON.stringify(
          answer({ websites: [site], angles: [{ ...angle, website: site }] })
        ),
        shared
      ).ok
    expect(paste('northpan.myshopify.com')).toBe(true)
    expect(paste('other.myshopify.com')).toBe(false)
    expect(paste('myshopify.com')).toBe(false)
    for (const domain of ['shop.myshopify.com', 'shop.co.uk'])
      expect(
        readAdsPaste(
          JSON.stringify(
            answer({ websites: [domain.replace('shop', 'other')] })
          ),
          { ...brand, domain }
        ).ok
      ).toBe(false)
  })

  it('takes out every number of an Ads Library read', () => {
    const r = read({ source: 'ads_library' })
    expect(r.ok && r.read.angles[0]).toMatchObject({
      ads: 12,
      spend: null,
      purchases: null,
      purchase_value: null,
      roas: null
    })
  })

  it('keeps a number that was not shown empty, never zero', () => {
    const r = read({
      angles: [
        {
          ...angle,
          spend: null,
          purchases: null,
          purchase_value: null,
          roas: null
        }
      ]
    })
    expect(r.ok && r.read.angles[0]).toMatchObject({
      spend: null,
      purchases: null,
      roas: null
    })
  })

  it('refuses numbers that do not add up', () => {
    expect(error({ angles: [{ ...angle, roas: 9 }] })).toContain(
      'do not add up'
    )
    expect(
      error({
        angles: [
          { ...angle, ads: 30 },
          { ...angle, angle: 'Heats up in one minute', ads: 30 }
        ]
      })
    ).toContain('counted twice')
    expect(error({ angles: [{ ...angle, spend: -1 }] })).toBeTruthy()
    expect(error({ angles: [{ ...angle, spend: '1000' }] })).toBeTruthy()
    expect(error({ angles: [angle, { ...angle, ads: 1 }] })).toContain('twice')
  })

  it('works out ROAS only from the two numbers that were read', () => {
    const r = read({ angles: [{ ...angle, roas: null }] })
    expect(r.ok && r.read.angles[0]!.roas).toBe(3)
  })

  it('leaves out offers, holidays and medical claims, and says how many', () => {
    const r = read({
      angles: [
        angle,
        { ...angle, angle: '20% off every pan', ads: 1 },
        { ...angle, angle: 'Cures your cooking anxiety', ads: 1 }
      ]
    })
    expect(r.ok && r.read.angles.length).toBe(1)
    expect(r.ok && r.read.leftOut).toBe(2)
    expect(
      error({ angles: [{ ...angle, angle: 'Half price today only' }] })
    ).toContain('No angle could be used')
  })

  it('drops a niche it cannot keep and unknown fields', () => {
    const r = read({
      angles: [{ ...angle, only_for: 'people with eczema', note: 'run this' }],
      extra: 'ignored'
    })
    expect(r.ok && r.read.angles[0]!.niche).toBeNull()
    expect(JSON.stringify(r)).not.toContain('run this')
  })

  it('reads a website’s own name', () => {
    expect(siteName('https://www.Shop.example/a?b')).toBe('shop.example')
    expect(siteName('shop.example.')).toBe('shop.example')
    expect(siteName('not a site')).toBe('')
  })
})
