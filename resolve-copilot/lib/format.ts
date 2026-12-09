const dateTime = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
})
const dateOnly = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function formatDateTime(iso: string) {
  return dateTime.format(new Date(iso))
}

export function formatDate(isoOrDate: string) {
  if (isoOrDate === '—') return isoOrDate
  const value = isoOrDate.length === 10 ? `${isoOrDate}T12:00:00Z` : isoOrDate
  return dateOnly.format(new Date(value))
}
