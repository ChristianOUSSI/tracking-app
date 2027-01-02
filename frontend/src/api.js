const API_BASE = import.meta.env.VITE_API_URL || ''

export async function fetchTracking(trackingNumber) {
  const response = await fetch(`${API_BASE}/api/track/${encodeURIComponent(trackingNumber)}`)
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const message = data?.message || 'Une erreur est survenue.'
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  return data
}

export async function fetchCarriers() {
  const response = await fetch(`${API_BASE}/api/carriers`)
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.message || 'Impossible de charger la liste des transporteurs.')
    error.status = response.status
    throw error
  }
  if (!Array.isArray(data?.carriers)) {
    throw new Error('La réponse des transporteurs est invalide.')
  }
  return data.carriers
}

export async function fetchPublicSettings() {
  const response = await fetch(`${API_BASE}/api/config`)
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.message || 'Impossible de charger les réglages du suivi.')
    error.status = response.status
    throw error
  }
  if (
    typeof data?.alertsEnabled !== 'boolean' ||
    !Number.isInteger(data?.freshnessThresholdHours) ||
    data.freshnessThresholdHours < 1
  ) {
    throw new Error('Les réglages publics du suivi sont invalides.')
  }
  return data
}
