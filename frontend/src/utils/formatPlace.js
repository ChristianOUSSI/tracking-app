export function formatPlace(place, language) {
  if (!place) return '-'
  if (typeof place === 'string') return place

  const locale = language === 'fr' ? 'fr-FR' : 'en-GB'
  let country = place.country
  if (typeof country === 'string' && country && typeof Intl.DisplayNames === 'function') {
    try {
      country =
        new Intl.DisplayNames([locale], { type: 'region' }).of(country.toUpperCase()) || country
    } catch {
      country = place.country
    }
  }

  return [place.city, country].filter(Boolean).join(', ') || '-'
}
