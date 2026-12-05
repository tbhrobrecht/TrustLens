/** Preference storage is optional: private windows and locked-down browsers may refuse it. */
export function readPreference(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
export function writePreference(key: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* Preference storage is optional. */ }
}

export const reviewerKey = 'trustlens.reviewer'
export const reviewKey = 'trustlens.review'
export const advanceKey = 'trustlens.advance'

/** The review to reopen: a `?review=` deep link wins over the last review opened in this browser. */
export function rememberedReview(): string | null {
  return new URLSearchParams(window.location.search).get('review') || readPreference(reviewKey)
}

/** Records the open review in storage and in the address bar, keeping other query parameters. */
export function rememberReview(id: string) {
  writePreference(reviewKey, id)
  const url = new URL(window.location.href)
  if (url.searchParams.get('review') === id) return
  url.searchParams.set('review', id)
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
}
