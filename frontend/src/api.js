import { isSupportedTransportMode } from './utils/transportModes.js'
import { supabase } from './supabaseClient.js'

const API_BASE = import.meta.env.VITE_API_URL || ''

async function getCustomerAuthHeaders() {
  if (!supabase) return {}
  const { data, error } = await supabase.auth.getSession()
  if (error) throw new Error(`Impossible de vérifier la session client: ${error.message}`)
  const accessToken = data.session?.access_token
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
}

export async function fetchTracking(trackingNumber) {
  const response = await fetch(`${API_BASE}/api/track/${encodeURIComponent(trackingNumber)}`, {
    headers: await getCustomerAuthHeaders(),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const message = data?.message || 'Une erreur est survenue.'
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  return data
}

export async function fetchCustomerUsage() {
  const response = await fetch(`${API_BASE}/api/account/usage`, {
    headers: await getCustomerAuthHeaders(),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(data?.message || 'Impossible de vérifier le quota de suivi.')
  }
  const quota = data?.quota
  if (
    typeof quota?.allowed !== 'boolean' ||
    !Number.isInteger(quota.used) ||
    !Number.isInteger(quota.monthly_limit) ||
    !Number.isInteger(quota.remaining) ||
    typeof quota.period !== 'string'
  ) {
    throw new Error('La réponse du quota de suivi est invalide.')
  }
  return quota
}

export async function fetchDemoShipments() {
  const response = await fetch(`${API_BASE}/api/demo/shipments`)
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.message || 'Impossible de charger les parcours de démonstration.')
    error.status = response.status
    throw error
  }
  if (!Array.isArray(data?.shipments)) {
    throw new Error('La réponse des parcours de démonstration est invalide.')
  }
  for (const record of data.shipments) {
    const events = record?.events
    const latestEvent = Array.isArray(events)
      ? [...events]
          .filter((event) => Number.isFinite(Date.parse(event?.timestamp)))
          .sort((first, second) => Date.parse(second.timestamp) - Date.parse(first.timestamp))[0]
      : null
    if (
      record?.carrier?.code !== 'demo' ||
      typeof record?.shipment?.trackingNumber !== 'string' ||
      !isSupportedTransportMode(record.shipment.transportMode) ||
      !Array.isArray(events) ||
      (latestEvent?.status && latestEvent.status !== record.shipment.currentStatus)
    ) {
      throw new Error('Les informations d’un parcours de démonstration sont incohérentes.')
    }
  }
  return data.shipments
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
    data.freshnessThresholdHours < 1 ||
    typeof data?.trackingQuotaEnabled !== 'boolean' ||
    (data.trackingQuotaEnabled &&
      (!Number.isInteger(data.freeMonthlyShipmentLimit) || data.freeMonthlyShipmentLimit < 1)) ||
    (!data.trackingQuotaEnabled && data.freeMonthlyShipmentLimit !== null)
  ) {
    throw new Error('Les réglages publics du suivi sont invalides.')
  }
  return data
}
