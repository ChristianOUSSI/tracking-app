import { isSupportedTransportMode } from '../utils/transportModes.js'

const TRACKED_SHIPMENTS_KEY = 'atlas.trackedShipments.v1'
const RECENT_TRACKING_KEY = 'atlas.recentTracking.v1'
const PREFERENCES_KEY = 'atlas.preferences.v1'
const TRACKING_NUMBER_PATTERN = /^[A-Z0-9-]{6,40}$/
const MAX_SAVED_SHIPMENTS = 50
const MAX_RECENT_TRACKING = 8
const AUTO_REFRESH_OPTIONS = new Set([0, 5, 15, 30])
const SHIPMENT_STATUSES = new Set([
  'PENDING',
  'INFO_RECEIVED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'EXCEPTION',
  'RETURNED',
])

const DEFAULT_PREFERENCES = Object.freeze({
  language: 'fr',
  browserNotifications: false,
  autoRefreshMinutes: 0,
})

export function createCustomerStore(storage) {
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
    throw new TypeError('Un espace de stockage compatible est requis.')
  }

  function read(key, fallback, description) {
    let value
    try {
      value = storage.getItem(key)
    } catch {
      throw new Error(`Impossible de lire ${description} sur cet appareil.`)
    }

    if (value === null) return fallback

    try {
      return JSON.parse(value)
    } catch {
      throw new Error(`Les données locales de ${description} sont illisibles.`)
    }
  }

  function write(key, value, description) {
    try {
      storage.setItem(key, JSON.stringify(value))
    } catch {
      throw new Error(`Impossible d’enregistrer ${description} sur cet appareil.`)
    }
  }

  function readShipments() {
    const shipments = read(TRACKED_SHIPMENTS_KEY, [], 'vos suivis')
    if (!Array.isArray(shipments)) {
      throw new Error('Les données locales de vos suivis sont invalides.')
    }
    return shipments
  }

  function readRecentTracking() {
    const records = read(RECENT_TRACKING_KEY, [], 'vos recherches récentes')
    if (!Array.isArray(records)) {
      throw new Error('Les données locales de vos recherches récentes sont invalides.')
    }

    return records.map((record) => {
      if (!record || typeof record !== 'object') {
        throw new Error('Une recherche récente enregistrée est invalide.')
      }
      const trackingNumber = normalizeNumber(record.trackingNumber)
      if (Number.isNaN(Date.parse(record.lastViewedAt))) {
        throw new Error(`La date de consultation de ${trackingNumber} est invalide.`)
      }
      const currentStatus = record.currentStatus ?? null
      if (currentStatus !== null && !SHIPMENT_STATUSES.has(currentStatus)) {
        throw new Error(`Le statut de ${trackingNumber} est invalide.`)
      }
      return {
        trackingNumber,
        lastViewedAt: record.lastViewedAt,
        currentStatus,
      }
    })
  }

  function readPreferences() {
    const preferences = read(PREFERENCES_KEY, DEFAULT_PREFERENCES, 'vos préférences')
    if (
      !preferences ||
      typeof preferences !== 'object' ||
      !['fr', 'en'].includes(preferences.language) ||
      typeof preferences.browserNotifications !== 'boolean' ||
      !AUTO_REFRESH_OPTIONS.has(preferences.autoRefreshMinutes ?? 0)
    ) {
      throw new Error('Les données locales de vos préférences sont invalides.')
    }
    return {
      ...DEFAULT_PREFERENCES,
      ...preferences,
      autoRefreshMinutes: preferences.autoRefreshMinutes ?? 0,
    }
  }

  function normalizeNumber(number) {
    const normalized = String(number).trim().toUpperCase()
    if (!TRACKING_NUMBER_PATTERN.test(normalized)) {
      throw new Error('Le numéro doit contenir de 6 à 40 lettres, chiffres ou tirets.')
    }
    return normalized
  }

  function normalizeTransportMode(transportMode, trackingNumber) {
    if (transportMode === undefined || transportMode === null || transportMode === '') return ''
    if (typeof transportMode !== 'string' || !isSupportedTransportMode(transportMode)) {
      throw new Error(`Le mode de transport du suivi ${trackingNumber} est invalide.`)
    }
    return transportMode
  }

  return {
    getSavedShipments() {
      return readShipments()
    },

    getRecentTracking() {
      return readRecentTracking()
    },

    recordRecentTracking(number, currentStatus = null) {
      const trackingNumber = normalizeNumber(number)
      if (currentStatus !== null && !SHIPMENT_STATUSES.has(currentStatus)) {
        throw new Error(`Le statut de ${trackingNumber} est invalide.`)
      }

      const records = readRecentTracking()
      const existing = records.find((record) => record.trackingNumber === trackingNumber)
      const updated = [
        {
          trackingNumber,
          lastViewedAt: new Date().toISOString(),
          currentStatus: currentStatus || existing?.currentStatus || null,
        },
        ...records.filter((record) => record.trackingNumber !== trackingNumber),
      ].slice(0, MAX_RECENT_TRACKING)

      write(RECENT_TRACKING_KEY, updated, 'vos recherches récentes')
      return updated
    },

    removeRecentTracking(number) {
      const trackingNumber = normalizeNumber(number)
      const updated = readRecentTracking().filter(
        (record) => record.trackingNumber !== trackingNumber,
      )
      write(RECENT_TRACKING_KEY, updated, 'vos recherches récentes')
      return updated
    },

    clearRecentTracking() {
      write(RECENT_TRACKING_KEY, [], 'vos recherches récentes')
      return []
    },

    exportData() {
      return {
        app: 'atlas-tracking',
        version: 1,
        exportedAt: new Date().toISOString(),
        shipments: readShipments(),
      }
    },

    importShipments(data) {
      if (!data || data.app !== 'atlas-tracking' || data.version !== 1 || !Array.isArray(data.shipments)) {
        throw new Error('Ce fichier de sauvegarde Atlas n’est pas reconnu.')
      }
      if (data.shipments.length > MAX_SAVED_SHIPMENTS) {
        throw new Error(`Une sauvegarde ne peut pas contenir plus de ${MAX_SAVED_SHIPMENTS} suivis.`)
      }

      const imported = data.shipments.map((item) => {
        if (!item || typeof item !== 'object') {
          throw new Error('La sauvegarde contient un suivi invalide.')
        }
        const trackingNumber = normalizeNumber(item.trackingNumber)
        const currentStatus = item.currentStatus ?? null
        const pinned = item.pinned
        const archived = item.archived
        const carrierCode = item.carrierCode
        const transportMode = normalizeTransportMode(item.transportMode, trackingNumber)
        const lastCheckedAt = item.lastCheckedAt
        if (currentStatus !== null && !SHIPMENT_STATUSES.has(currentStatus)) {
          throw new Error(`Le statut du suivi ${trackingNumber} est invalide.`)
        }
        if (pinned !== undefined && typeof pinned !== 'boolean') {
          throw new Error(`L’état épinglé du suivi ${trackingNumber} est invalide.`)
        }
        if (archived !== undefined && typeof archived !== 'boolean') {
          throw new Error(`L’état archivé du suivi ${trackingNumber} est invalide.`)
        }
        if (carrierCode !== undefined && (typeof carrierCode !== 'string' || carrierCode.length > 80)) {
          throw new Error(`Le transporteur du suivi ${trackingNumber} est invalide.`)
        }
        if (
          lastCheckedAt !== undefined &&
          lastCheckedAt !== null &&
          (typeof lastCheckedAt !== 'string' || Number.isNaN(Date.parse(lastCheckedAt)))
        ) {
          throw new Error(`La date de vérification du suivi ${trackingNumber} est invalide.`)
        }
        if (item.label !== undefined && typeof item.label !== 'string') {
          throw new Error(`Le nom du suivi ${trackingNumber} est invalide.`)
        }
        if (item.savedAt !== undefined && Number.isNaN(Date.parse(item.savedAt))) {
          throw new Error(`La date du suivi ${trackingNumber} est invalide.`)
        }
        return {
          trackingNumber,
          label: String(item.label || '').trim().slice(0, 60),
          currentStatus,
          pinned,
          archived,
          carrierCode,
          ...(transportMode ? { transportMode } : {}),
          lastCheckedAt,
          savedAt: item.savedAt || new Date().toISOString(),
        }
      })

      const importedByNumber = new Map()
      for (const item of imported) importedByNumber.set(item.trackingNumber, item)

      const current = readShipments()
      const merged = new Map(current.map((item) => [item.trackingNumber, item]))
      for (const item of importedByNumber.values()) {
        const existing = merged.get(item.trackingNumber)
        const transportMode = item.transportMode || existing?.transportMode || ''
        merged.set(item.trackingNumber, {
          ...item,
          label: item.label || existing?.label || '',
          currentStatus: item.currentStatus || existing?.currentStatus || null,
          pinned: item.pinned === undefined ? Boolean(existing?.pinned) : item.pinned,
          archived: item.archived === undefined ? Boolean(existing?.archived) : item.archived,
          carrierCode: item.carrierCode || existing?.carrierCode || '',
          ...(transportMode ? { transportMode } : {}),
          lastCheckedAt:
            item.lastCheckedAt === undefined || item.lastCheckedAt === null
              ? existing?.lastCheckedAt ?? null
              : item.lastCheckedAt,
          savedAt: existing?.savedAt || item.savedAt,
        })
      }

      if (merged.size > MAX_SAVED_SHIPMENTS) {
        throw new Error(`Vous pouvez enregistrer jusqu’à ${MAX_SAVED_SHIPMENTS} suivis sur cet appareil.`)
      }

      const updated = [...merged.values()]
      write(TRACKED_SHIPMENTS_KEY, updated, 'vos suivis')
      return updated
    },

    saveTracking(number, {
      label = '',
      currentStatus = null,
      lastCheckedAt = null,
      carrierCode = '',
      transportMode,
    } = {}) {
      const trackingNumber = normalizeNumber(number)
      const shipments = readShipments()
      const existing = shipments.find((shipment) => shipment.trackingNumber === trackingNumber)

      if (typeof carrierCode !== 'string' || carrierCode.length > 80) {
        throw new Error(`Le transporteur du suivi ${trackingNumber} est invalide.`)
      }
      const normalizedTransportMode = normalizeTransportMode(transportMode, trackingNumber)
      if (
        lastCheckedAt !== null &&
        (typeof lastCheckedAt !== 'string' || Number.isNaN(Date.parse(lastCheckedAt)))
      ) {
        throw new Error(`La date de vérification du suivi ${trackingNumber} est invalide.`)
      }

      if (!existing && shipments.length >= MAX_SAVED_SHIPMENTS) {
        throw new Error(`Vous pouvez enregistrer jusqu’à ${MAX_SAVED_SHIPMENTS} suivis sur cet appareil.`)
      }

      const saved = {
        trackingNumber,
        label: String(label || existing?.label || '').trim().slice(0, 60),
        currentStatus: currentStatus || existing?.currentStatus || null,
        pinned: existing?.pinned ?? false,
        archived: existing?.archived ?? false,
        carrierCode: carrierCode || existing?.carrierCode || '',
        ...((normalizedTransportMode || existing?.transportMode)
          ? { transportMode: normalizedTransportMode || existing.transportMode }
          : {}),
        lastCheckedAt: lastCheckedAt || existing?.lastCheckedAt || null,
        savedAt: existing?.savedAt || new Date().toISOString(),
      }
      const updated = existing
        ? shipments.map((shipment) =>
            shipment.trackingNumber === trackingNumber ? saved : shipment,
          )
        : [saved, ...shipments]
      write(TRACKED_SHIPMENTS_KEY, updated, 'vos suivis')
      return updated
    },

    removeTracking(number) {
      const trackingNumber = normalizeNumber(number)
      const updated = readShipments().filter((shipment) => shipment.trackingNumber !== trackingNumber)
      write(TRACKED_SHIPMENTS_KEY, updated, 'vos suivis')
      return updated
    },

    clearShipments() {
      write(TRACKED_SHIPMENTS_KEY, [], 'vos suivis')
      return []
    },

    renameTracking(number, label) {
      const trackingNumber = normalizeNumber(number)
      const normalizedLabel = String(label).trim().slice(0, 60)
      const shipments = readShipments()
      const exists = shipments.some((shipment) => shipment.trackingNumber === trackingNumber)
      if (!exists) throw new Error('Ce suivi n’est pas enregistré sur cet appareil.')

      const updated = shipments.map((shipment) =>
        shipment.trackingNumber === trackingNumber
          ? { ...shipment, label: normalizedLabel }
          : shipment,
      )
      write(TRACKED_SHIPMENTS_KEY, updated, 'vos suivis')
      return updated
    },

    setPinnedTracking(number, pinned) {
      const trackingNumber = normalizeNumber(number)
      if (typeof pinned !== 'boolean') {
        throw new Error('L’état épinglé doit être activé ou désactivé.')
      }

      const shipments = readShipments()
      if (!shipments.some((shipment) => shipment.trackingNumber === trackingNumber)) {
        throw new Error('Ce suivi n’est pas enregistré sur cet appareil.')
      }

      const updated = shipments.map((shipment) =>
        shipment.trackingNumber === trackingNumber ? { ...shipment, pinned } : shipment,
      )
      write(TRACKED_SHIPMENTS_KEY, updated, 'vos suivis')
      return updated
    },

    setArchivedTracking(number, archived) {
      const trackingNumber = normalizeNumber(number)
      if (typeof archived !== 'boolean') {
        throw new Error('L’état archivé doit être activé ou désactivé.')
      }
      const shipments = readShipments()
      if (!shipments.some((shipment) => shipment.trackingNumber === trackingNumber)) {
        throw new Error('Ce suivi n’est pas enregistré sur cet appareil.')
      }
      const updated = shipments.map((shipment) =>
        shipment.trackingNumber === trackingNumber ? { ...shipment, archived } : shipment,
      )
      write(TRACKED_SHIPMENTS_KEY, updated, 'vos suivis')
      return updated
    },

    getPreferences() {
      return { ...readPreferences() }
    },

    updatePreferences(changes) {
      const current = readPreferences()
      const updated = { ...current, ...changes }
      if (
        !['fr', 'en'].includes(updated.language) ||
        typeof updated.browserNotifications !== 'boolean' ||
        !AUTO_REFRESH_OPTIONS.has(updated.autoRefreshMinutes)
      ) {
        throw new Error('Cette préférence n’est pas reconnue.')
      }
      write(PREFERENCES_KEY, updated, 'vos préférences')
      return updated
    },
  }
}

export function getCustomerStore(userId = '') {
  if (!globalThis.localStorage) {
    throw new Error('Le stockage local est indisponible dans ce navigateur.')
  }
  if (!userId) return createCustomerStore(globalThis.localStorage)

  const prefix = `atlas.account.${userId}.`
  const scopedStorage = {
    getItem(key) {
      return globalThis.localStorage.getItem(`${prefix}${key}`)
    },
    setItem(key, value) {
      globalThis.localStorage.setItem(`${prefix}${key}`, value)
    },
  }
  return createCustomerStore(scopedStorage)
}
