import type { AutopilotView, UpcomingView } from './view'

/**
 * ASK-CHAT-001: how GROS runs the campaigns, as five short steps with where
 * each one stands. The owner reads this instead of a story.
 */
export type Step = {
  label: string
  /** stop: it cannot go on by itself. */
  state: 'done' | 'now' | 'next' | 'stop'
  note: string | null
  /** Where he puts a missing thing right. */
  fix?: { href: string; label: string }
}

/** What the worker says it misses, in a few words, with the way there. */
function missing(problem: string): Pick<Step, 'note' | 'fix'> | null {
  if (/connect your Claude/.test(problem))
    return {
      note: 'Claude is not connected',
      fix: { href: '/settings/claude', label: 'Connect' }
    }
  if (/engaged segment/.test(problem))
    return {
      note: 'No segment of people who open or click',
      fix: { href: '/audiences', label: 'Make one' }
    }
  if (/product in stock/.test(problem))
    return {
      note: 'No product in stock',
      fix: { href: '/brand/products', label: 'See products' }
    }
  return null
}

const day = (x: { date: string | null; time: string | null }) =>
  `${new Date(`${x.date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })}${x.time ? ` at ${x.time}` : ''}`

export function processSteps(x: {
  state: AutopilotView['state']
  /** Past emails he read; null: not read yet. */
  read: number | null
  problem: string | null
  /** The worker looked at the days ahead at least once. */
  planned: boolean
  /** When it looks again, in words. */
  again: string | null
  upcoming: readonly UpcomingView[]
  sendingOff: boolean
}): Step[] {
  const running = x.state === 'running'
  const lacks = running && x.problem ? missing(x.problem) : null
  const total = x.upcoming.length
  const ready = x.upcoming.filter((u) => u.ready).length
  const stuck = x.upcoming.filter((u) => u.problem).length
  const next = x.upcoming.find((u) => u.date && !u.problem)
  const failed = running && !!x.problem && !lacks
  const checked = running && !lacks && (x.planned || total > 0)
  return [
    {
      label: 'Read your past emails',
      state: x.state === 'studying' ? 'now' : 'done',
      note:
        x.state === 'studying' || x.read === null
          ? null
          : x.read
            ? `${x.read} read`
            : 'None sent yet'
    },
    {
      label: 'Check your store',
      state: lacks ? 'stop' : checked ? 'done' : running ? 'now' : 'next',
      note: lacks?.note ?? null,
      ...(lacks?.fix ? { fix: lacks.fix } : {})
    },
    {
      label: 'Plan 15 days',
      state: total
        ? 'done'
        : failed
          ? 'stop'
          : checked
            ? x.again
              ? 'done'
              : 'now'
            : 'next',
      note: total
        ? `${total} ${total === 1 ? 'campaign' : 'campaigns'}`
        : failed || (checked && x.again)
          ? `${failed ? 'Did not work' : 'No campaign yet'}${x.again ? `. I look again ${x.again}` : ''}`
          : null
    },
    {
      label: 'Make and check each email',
      state: !total ? 'next' : ready + stuck < total ? 'now' : 'done',
      note: total ? `${ready} of ${total} ready` : null
    },
    {
      label: 'Send',
      state: x.sendingOff ? 'stop' : ready ? 'now' : 'next',
      note: x.sendingOff ? 'Switched off for now' : next ? day(next) : null
    }
  ]
}
