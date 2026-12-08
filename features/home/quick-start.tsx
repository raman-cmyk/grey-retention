'use client'
import { useRef, useState } from 'react'
import { CalendarDays, Layers, Mail, X } from 'lucide-react'
import { emailIdeas } from './ideas'
const choices = [
  { key: 'month', title: 'Plan a month', icon: CalendarDays },
  { key: 'sequence', title: 'Launch a campaign sequence', icon: Layers },
  { key: 'email', title: 'Pick an email to send', icon: Mail }
] as const
export function QuickStart({
  onChoose
}: {
  onChoose: (prompt: string) => void
}) {
  const [open, setOpen] = useState<(typeof choices)[number]['key'] | null>(null)
  const triggers = useRef<Record<string, HTMLButtonElement | null>>({})
  const [month, setMonth] = useState('')
  const [launch, setLaunch] = useState('')
  const choose = (prompt: string) => {
    onChoose(prompt)
    setOpen(null)
  }
  return (
    <div className="mt-6">
      <div className="grid gap-3 sm:grid-cols-3">
        {choices.map(({ key, title, icon: Icon }) => (
          <button
            key={key}
            ref={(element) => {
              triggers.current[key] = element
            }}
            type="button"
            aria-expanded={open === key}
            aria-controls="home-quick-start"
            onClick={() => setOpen(open === key ? null : key)}
            className={`flex min-h-12 items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium ${open === key ? 'border-[var(--forest)] bg-[var(--lime-soft)]' : 'border-[var(--line)] bg-[var(--mist)] hover:bg-[var(--lime-soft)]'}`}
          >
            <Icon
              size={19}
              aria-hidden
              className="shrink-0 text-[var(--forest)]"
            />
            {title}
          </button>
        ))}
      </div>
      {open ? (
        <section
          id="home-quick-start"
          aria-label="Choose your starting point"
          className="mt-4 rounded-xl bg-[var(--mist)] p-5"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold">
              {open === 'month'
                ? 'Which month are we planning?'
                : open === 'sequence'
                  ? 'What are you launching?'
                  : 'What would you like to send?'}
            </h3>
            <button
              type="button"
              aria-label="Close starting point"
              onClick={() => {
                triggers.current[open]?.focus()
                setOpen(null)
              }}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-lg"
            >
              <X size={18} />
            </button>
          </div>
          {open === 'month' ? (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                const selectedMonth = new FormData(event.currentTarget).get(
                  'month'
                )
                if (
                  typeof selectedMonth !== 'string' ||
                  !/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedMonth)
                )
                  return
                const label = new Date(
                  `${selectedMonth}-01T12:00:00Z`
                ).toLocaleDateString('en-US', {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC'
                })
                choose(
                  `Help me plan our campaigns for ${label}. Start with our brand, competitor emails, relevant holidays and audience needs. Propose the calendar and reference ideas for review; ask for any missing details before building emails.`
                )
              }}
            >
              <label className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
                Month
                <input
                  type="month"
                  name="month"
                  required
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                  className="min-h-11 min-w-0 rounded-lg border border-[var(--line)] bg-white px-3"
                />
              </label>
              <button className="min-h-11 rounded-lg bg-[var(--forest)] px-4 text-sm font-semibold text-white">
                Start planning
              </button>
            </form>
          ) : open === 'sequence' ? (
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                const selectedLaunch = new FormData(event.currentTarget).get(
                  'launch'
                )
                if (
                  typeof selectedLaunch !== 'string' ||
                  !selectedLaunch.trim()
                )
                  return
                choose(
                  `Help me plan a campaign sequence for: ${selectedLaunch.trim()}. Ask about the launch date, offer and audience if missing. Use relevant competitor references to propose a connected sequence, then let me review it before building or scheduling anything.`
                )
              }}
            >
              <label className="flex flex-col gap-2 text-sm">
                Launch or event
                <input
                  required
                  maxLength={300}
                  name="launch"
                  value={launch}
                  onChange={(event) => setLaunch(event.target.value)}
                  placeholder="A product drop, a collection, a sale…"
                  className="min-h-11 rounded-lg border border-[var(--line)] bg-white px-3"
                />
              </label>
              <button className="min-h-11 self-start rounded-lg bg-[var(--forest)] px-4 text-sm font-semibold text-white">
                Build the brief
              </button>
            </form>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {emailIdeas.map((idea) => (
                <button
                  type="button"
                  key={idea.key}
                  onClick={() => choose(idea.prompt)}
                  className="rounded-lg bg-white p-3 text-left hover:bg-[var(--lime-soft)]"
                >
                  <span className="block text-sm font-semibold">
                    {idea.title}
                  </span>
                  <span className="mt-1 block text-sm text-[var(--stone)]">
                    {idea.line}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  )
}
