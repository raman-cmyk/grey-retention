import { describe, expect, it } from 'vitest'
import type { KlaviyoState } from '@/features/settings/read-model'
import {
  klaviyoWorking,
  openPlace,
  setupDestination,
  setupFlow,
  siteDomain,
  stepName,
  stepOf,
  confirmedSteps,
  websiteOf,
  type SetupRecords
} from './flow-model'

const none: SetupRecords = {
  domain: null,
  confirmedSite: null,
  klaviyoWorking: false,
  offersSet: false,
  footerChosen: false,
  confirmed: [],
  following: 0,
  rivalsSkipped: false,
  finished: false
}
const all: SetupRecords = {
  domain: 'cedarlane.example',
  confirmedSite: 'cedarlane.example',
  klaviyoWorking: true,
  offersSet: true,
  footerChosen: true,
  confirmed: confirmedSteps,
  following: 1,
  rivalsSkipped: false,
  finished: false
}
const done = (records: SetupRecords) =>
  setupFlow(records)
    .steps.filter((s) => s.done)
    .map((s) => s.key)

const klaviyo = (extra: Partial<KlaviyoState> = {}): KlaviyoState => ({
  status: 'connected',
  mode: 'sample',
  keyStatus: null,
  accountLabel: 'Sample account',
  keyHint: 'pk_abc••••wxyz',
  checkedAt: null,
  missingLater: [],
  ...extra
})

describe('siteDomain (as the database reads a website)', () => {
  it('lowers it and drops www.', () => {
    expect(siteDomain('  WWW.CedarLane.example ')).toBe('cedarlane.example')
    expect(siteDomain('shop.cedarlane.example')).toBe('shop.cedarlane.example')
  })
  it('trims only spaces, as the database does, and takes at most 253 characters', () => {
    expect(siteDomain('\tcedarlane.example')).toBeNull()
    expect(siteDomain('cedarlane.example\n')).toBeNull()
    const long = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`
    expect(long).toHaveLength(253)
    expect(siteDomain(long)).toBe(long)
    expect(siteDomain(`e${long}`)).toBeNull()
  })
  it('is no website for an address, a bare word, numbers or nothing', () => {
    for (const bad of [
      'https://cedarlane.example',
      'cedarlane.example/shop',
      'cedarlane',
      '10.0.0.1',
      'cedar lane.example',
      '-cedar.example',
      '',
      null,
      undefined
    ])
      expect(siteDomain(bad)).toBeNull()
  })
})

describe('websiteOf (what the owner typed)', () => {
  it('takes a link or a bare website', () => {
    expect(websiteOf('https://WWW.CedarLane.example/shop?x=1')).toBe(
      'cedarlane.example'
    )
    expect(websiteOf(' cedarlane.example/ ')).toBe('cedarlane.example')
    expect(websiteOf('http://shop.cedarlane.example#top')).toBe(
      'shop.cedarlane.example'
    )
  })
  it('refuses a port, a name and password, spaces or nothing', () => {
    for (const bad of [
      'cedarlane.example:8080',
      'https://me:secret@cedarlane.example',
      'cedar lane',
      'ftp://cedarlane.example',
      ''
    ])
      expect(websiteOf(bad)).toBeNull()
  })
})

describe('klaviyoWorking (the Settings rule)', () => {
  it('is connected and not refused', () => {
    expect(klaviyoWorking(klaviyo(), false)).toBe(true)
    expect(klaviyoWorking(klaviyo({ status: 'expired' }), false)).toBe(false)
    expect(klaviyoWorking(klaviyo({ status: 'none' }), false)).toBe(false)
    expect(
      klaviyoWorking(klaviyo({ mode: 'live', keyStatus: 'refused' }), true)
    ).toBe(false)
    expect(klaviyoWorking(null, false)).toBe(false)
  })
  it('with live keys on, needs a real key, not the sample connection', () => {
    expect(klaviyoWorking(klaviyo(), true)).toBe(false)
    expect(
      klaviyoWorking(klaviyo({ mode: 'live', keyStatus: 'active' }), true)
    ).toBe(true)
  })
})

describe('setupFlow (ONB-NEW-001)', () => {
  it('starts at Connect with nothing saved', () => {
    const flow = setupFlow(none)
    expect(flow.steps.map((s) => s.name)).toEqual([
      'Connect',
      'Look',
      'Products',
      'Customers',
      'Angles',
      'Words',
      'Growth',
      'Offers',
      'Rivals',
      'Final check'
    ])
    expect(flow.current).toBe(0)
    expect(flow.allDone).toBe(false)
    expect(openPlace(flow)).toBe('connect')
  })

  it('needs a real website and Klaviyo for Connect, neither alone', () => {
    const site = { ...none, domain: 'cedarlane.example' }
    expect(done(site)).toEqual([])
    expect(done({ ...none, klaviyoWorking: true })).toEqual([])
    expect(
      done({ ...site, domain: 'not a site', klaviyoWorking: true })
    ).toEqual([])
    expect(done({ ...site, klaviyoWorking: true })).toEqual(['connect'])
  })

  it('needs the same website confirmed and a footer for Look', () => {
    const look = {
      ...none,
      domain: 'WWW.CedarLane.example',
      confirmedSite: 'cedarlane.example',
      footerChosen: true
    }
    expect(done(look)).toEqual(['look'])
    expect(done({ ...look, footerChosen: false })).toEqual([])
    // The owner changed the website: Look needs a new look.
    expect(done({ ...look, domain: 'cedarlane-two.example' })).toEqual([])
    // A mark without a saved website counts for nothing.
    expect(done({ ...look, domain: null })).toEqual([])
  })

  it('takes each confirmed page as done by its own mark only', () => {
    for (const step of confirmedSteps)
      expect(done({ ...none, confirmed: [step] })).toEqual([step])
  })

  it('takes Rivals as done by following a brand or by the skip', () => {
    expect(done({ ...all, following: 0 })).not.toContain('rivals')
    expect(done({ ...all, following: 0, rivalsSkipped: true })).toContain(
      'rivals'
    )
    expect(done({ ...all, following: 3 })).toContain('rivals')
  })

  it('opens the first step not done, never a done one ahead of it', () => {
    const flow = setupFlow({ ...all, confirmedSite: null })
    expect(flow.current).toBe(1)
    expect(openPlace(flow)).toBe('look')
    expect(openPlace(flow, 'rivals')).toBe('look')
    expect(openPlace(flow, 'check')).toBe('look')
    expect(openPlace(flow, 'connect')).toBe('connect')
  })

  it('lets a done step and Now be opened again, and ignores an unknown one', () => {
    const flow = setupFlow({ ...all, offersSet: false })
    expect(flow.current).toBe(7)
    expect(openPlace(flow, 'words')).toBe('words')
    expect(openPlace(flow, 'offers')).toBe('offers')
    expect(openPlace(flow, 'rivals')).toBe('offers')
    expect(openPlace(flow, 'nonsense')).toBe('offers')
    expect(openPlace(flow, null)).toBe('offers')
  })

  it('keeps links with the old step names working', () => {
    const flow = setupFlow(all)
    for (const [old, now] of [
      ['store', 'connect'],
      ['klaviyo', 'connect'],
      ['brand', 'look'],
      ['footer', 'look'],
      ['discount', 'offers'],
      ['finish', 'check']
    ] as const)
      expect(openPlace(flow, old)).toBe(now)
    expect(stepName('klaviyo')).toBe('Connect')
    expect(stepName('words')).toBe('Words')
    expect(stepName('odd')).toBeNull()
    expect(stepName(undefined)).toBeNull()
  })

  it('opens the pages beside the steps only when they can help', () => {
    const start = setupFlow(none)
    expect(openPlace(start, 'claude')).toBe('claude')
    expect(openPlace(start, 'learn')).toBe('connect')
    expect(openPlace(start, 'ready')).toBe('connect')
    expect(openPlace(setupFlow(all), 'learn')).toBe('learn')
    expect(openPlace(setupFlow(all), 'ready')).toBe('check')
    expect(openPlace(setupFlow({ ...all, finished: true }), 'ready')).toBe(
      'ready'
    )
    expect([stepOf('claude'), stepOf('learn'), stepOf('ready')]).toEqual([
      'connect',
      'connect',
      'check'
    ])
    expect(stepOf('words')).toBe('words')
  })

  it('never sends an owner who finished before back for a step added since', () => {
    const old = { ...all, footerChosen: false, confirmed: [], finished: true }
    expect(setupFlow(old).allDone).toBe(true)
    expect(setupDestination(setupFlow(old))).toBe('home')
    expect(setupFlow({ ...old, finished: false }).allDone).toBe(false)
  })

  it('says whether the workspace has its onboarding row', () => {
    expect(setupFlow(none).tracked).toBe(false)
    expect(setupFlow({ ...none, tracked: true }).tracked).toBe(true)
  })

  it('opens Final check once every step is done, any step still open', () => {
    const flow = setupFlow(all)
    expect(flow.allDone).toBe(true)
    expect(flow.current).toBe(9)
    expect(flow.steps[9]!.done).toBe(false)
    expect(openPlace(flow)).toBe('check')
    expect(openPlace(flow, 'rivals')).toBe('rivals')
    expect(setupFlow({ ...all, finished: true }).steps[9]!.done).toBe(true)
  })

  it('goes Home only once finished with every step still done (UI-ONBe)', () => {
    const finished = setupFlow({ ...all, finished: true })
    expect(setupDestination(finished)).toBe('home')
    expect(setupDestination(finished, 'connect')).toBe('connect')
    // A finished owner changed the website: the look is looked at again.
    const changed = setupFlow({
      ...all,
      domain: 'cedarlane-two.example',
      finished: true
    })
    expect(setupDestination(changed)).toBe('look')
    expect(setupDestination(setupFlow(all))).toBe('check')
  })
})

describe('a step that waits for its read (VISION section 5)', () => {
  const waiting = (records: SetupRecords) =>
    setupFlow(records)
      .steps.filter((s) => s.waiting)
      .map((s) => s.key)
  const reading: SetupRecords = {
    ...none,
    domain: 'cedarlane.example',
    klaviyoWorking: true,
    siteReading: true,
    catalogReading: true
  }

  it('is not Now while it is read: Now moves to the next step', () => {
    const flow = setupFlow(reading)
    expect(waiting(reading)).toEqual(['look', 'products'])
    expect(flow.steps[1]!.done).toBe(false)
    expect(openPlace(flow)).toBe('customers')
    // It can be opened (to see the read); a step ahead of Now cannot.
    expect(openPlace(flow, 'look')).toBe('look')
    expect(openPlace(flow, 'offers')).toBe('customers')
  })

  it('withholds the finish while it waits, with every other step done', () => {
    const records = { ...all, confirmedSite: null, siteReading: true }
    const flow = setupFlow(records)
    expect(waiting(records)).toEqual(['look'])
    expect(flow.allDone).toBe(false)
    expect(setupDestination(flow)).toBe('check')
    // A finished owner whose new website is read first: not Home either.
    expect(setupDestination(setupFlow({ ...records, finished: true }))).toBe(
      'check'
    )
  })

  it('is Now again once it was read, or its read failed', () => {
    const read = { ...reading, siteReading: false }
    expect(waiting(read)).toEqual(['products'])
    expect(openPlace(setupFlow(read))).toBe('look')
  })

  it('never waits before the store is connected, or once confirmed', () => {
    expect(waiting({ ...reading, klaviyoWorking: false })).toEqual([])
    expect(
      waiting({ ...all, siteReading: true, catalogReading: true })
    ).toEqual([])
  })
})
