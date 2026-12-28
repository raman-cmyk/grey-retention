const dayFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC'
})
const timeFormat = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC'
})

/** "Tue, Dec 1 at 12:11 AM", as the store's clock had it. */
export function whenLabel(date: string, time: string | null) {
  const day = dayFormat.format(new Date(`${date}T12:00:00Z`))
  const at = time ? new Date(`${date}T${time.slice(0, 5)}:00Z`) : null
  return at && !Number.isNaN(at.getTime())
    ? `${day} at ${timeFormat.format(at)}`
    : day
}
