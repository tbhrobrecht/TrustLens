const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]]

/** "2 hr. ago", "yesterday", "just now"; anything older than a week falls back to a short date. */
export function relativeTime(iso: string, now = Date.now()) {
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return iso
  const seconds = Math.round((time - now) / 1000)
  if (Math.abs(seconds) < 45) return 'just now'
  if (Math.abs(seconds) >= 7 * 86400) {
    const date = new Date(time)
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(date.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) })
  }
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })
  for (const [unit, size] of units) if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit)
  return format.format(Math.round(seconds / 60), 'minute')
}

/** Full local timestamp, for tooltips next to a relative label. */
export function absoluteTime(iso: string) { return new Date(iso).toLocaleString() }
