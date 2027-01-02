import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../authContext.js'
import CarrierMark from '../components/CarrierMark.jsx'
import SiteHeader from '../components/SiteHeader.jsx'
import {
  fetchCarriers,
  fetchCustomerUsage,
  fetchPublicSettings,
  fetchTracking,
} from '../api.js'
import { useLocale } from '../localeContext.js'
import { getCustomerStore } from '../services/customerStore.js'
import { formatPlace } from '../utils/formatPlace.js'
import { formatShipmentCsv } from '../utils/shipmentReport.js'
import { getShipmentStatus, sortSavedShipments } from '../utils/savedShipmentList.js'
import { isTrackingDataStale } from '../utils/trackingFreshness.js'
import { getLatestTrackingEvent } from '../utils/trackingEvents.js'
import { loadCustomerAccount, saveCustomerAccount } from '../services/customerAccount.js'
import { supabaseConfigured } from '../supabaseClient.js'
import { CARRIER_CATALOG } from '../data/carrierCatalog.js'
import './AccountPage.css'

const MOVING_STATUSES = new Set(['PENDING', 'INFO_RECEIVED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'])
const ATTENTION_STATUSES = new Set(['EXCEPTION', 'RETURNED'])

async function loadTrackingRecords(records) {
  return Promise.all(
    records.map(async (record) => {
      try {
        const result = await fetchTracking(record.trackingNumber)
        return { ...record, result, error: null }
      } catch (error) {
        return { ...record, result: null, error }
      }
    }),
  )
}

function withLatestTrackingData(shipment, trackingData) {
  const latest = trackingData[shipment.trackingNumber]
  return latest ? { ...shipment, result: latest.result, error: latest.error } : shipment
}

function notifyStatusChange(item, previousStatus, currentStatus, preferences, t, alertsEnabled) {
  if (
    !alertsEnabled ||
    !preferences.browserNotifications ||
    !previousStatus ||
    previousStatus === currentStatus ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return
  }

  new Notification(t.notificationsChanged, {
    body: `${item.label || item.trackingNumber} · ${t.status[currentStatus] || currentStatus}`,
  })
}

function readSavedShipments() {
  try {
    return { shipments: getCustomerStore().getSavedShipments(), error: '' }
  } catch (error) {
    return { shipments: [], error: error.message }
  }
}

function readLocalPreferences() {
  try {
    return getCustomerStore().getPreferences()
  } catch {
    return { browserNotifications: false, autoRefreshMinutes: 0 }
  }
}

export default function AccountPage() {
  const { t, language, changeLanguage } = useLocale()
  const { user, loading: authLoading, supabase } = useAuth()
  const [saved, setSaved] = useState(() => (
    supabaseConfigured ? { shipments: [], error: '' } : readSavedShipments()
  ))
  const [initialPreferences] = useState(readLocalPreferences)
  const [trackingData, setTrackingData] = useState({})
  const [trackingNumbers, setTrackingNumbers] = useState('')
  const [filter, setFilter] = useState('all')
  const [sortBy, setSortBy] = useState('recent')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [authWorking, setAuthWorking] = useState(false)
  const [refreshingNumbers, setRefreshingNumbers] = useState(() => new Set())
  const [feedbackState, setFeedbackState] = useState({ language, message: '' })
  const [errorMessage, setErrorMessage] = useState(
    saved.error || (initialPreferences.language ? '' : 'Impossible de lire vos préférences locales.'),
  )
  const [carriers, setCarriers] = useState([])
  const [carrierError, setCarrierError] = useState('')
  const [publicSettings, setPublicSettings] = useState(null)
  const [customerQuota, setCustomerQuota] = useState(null)
  const [autoRefreshMinutes, setAutoRefreshMinutes] = useState(
    initialPreferences.autoRefreshMinutes || 0,
  )
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    initialPreferences.browserNotifications,
  )
  const [carrierFilter, setCarrierFilter] = useState('')
  const refreshLock = useRef(false)
  const refreshHandler = useRef(null)
  const feedback = feedbackState.language === language ? feedbackState.message : ''

  useEffect(() => {
    let cancelled = false
    let loadingSettings = false
    async function refreshPublicSettings() {
      if (loadingSettings || document.visibilityState === 'hidden') return
      loadingSettings = true
      try {
        const settings = await fetchPublicSettings()
        if (!cancelled) setPublicSettings(settings)
      } catch (error) {
        if (!cancelled) setErrorMessage(error.message)
      } finally {
        loadingSettings = false
      }
    }
    refreshPublicSettings()
    const intervalId = window.setInterval(refreshPublicSettings, 60_000)
    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [])

  function showFeedback(message) {
    setFeedbackState({ language, message })
  }

  const getStore = useCallback(() => getCustomerStore(user?.id || ''), [user?.id])
  const alertsEnabled = publicSettings?.alertsEnabled === true

  useEffect(() => {
    if (!publicSettings?.trackingQuotaEnabled || !user?.id) {
      setCustomerQuota(null)
      return undefined
    }

    let cancelled = false
    fetchCustomerUsage()
      .then((quota) => {
        if (!cancelled) setCustomerQuota(quota)
      })
      .catch((error) => {
        if (!cancelled) setErrorMessage(error.message)
      })
    return () => {
      cancelled = true
    }
  }, [publicSettings?.trackingQuotaEnabled, user?.id])

  const persistStore = useCallback(
    async (store = getStore()) => saveCustomerAccount(user?.id, store),
    [getStore, user?.id],
  )

  async function signOutAccount() {
    if (!supabase || !user) return
    setAuthWorking(true)
    setSaved({ shipments: [], error: '' })
    setTrackingData({})
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      showFeedback(t.authSignedOut)
    } catch (error) {
      setErrorMessage(error.message || t.authRequestFailed)
    } finally {
      setAuthWorking(false)
    }
  }

  useEffect(() => {
    if (authLoading) return undefined
    let cancelled = false
    async function loadInitialData() {
      try {
        const store = getStore()
        if (user?.id) {
          const remote = await loadCustomerAccount(user.id)
          if (remote) {
            const localShipments = store.getSavedShipments()
            store.clearShipments()
            try {
              store.importShipments({
                app: 'atlas-tracking',
                version: 1,
                shipments: remote.shipments,
              })
              store.importShipments({
                app: 'atlas-tracking',
                version: 1,
                shipments: localShipments,
              })
            } catch (error) {
              store.clearShipments()
              store.importShipments({
                app: 'atlas-tracking',
                version: 1,
                shipments: localShipments,
              })
              throw error
            }
            if (remote.preferences) store.updatePreferences(remote.preferences)
          }
          await persistStore(store)
        }
        const preferences = store.getPreferences()
        setAutoRefreshMinutes(preferences.autoRefreshMinutes || 0)
        setNotificationsEnabled(preferences.browserNotifications)
        const records = store.getSavedShipments()
        const results = await loadTrackingRecords(records)
        if (!cancelled) {
          setTrackingData(Object.fromEntries(results.map((item) => [item.trackingNumber, item])))
          const stillSaved = new Set(
            store.getSavedShipments().map((item) => item.trackingNumber),
          )
          for (const item of results) {
            if (!item.result || !stillSaved.has(item.trackingNumber)) continue
            store.saveTracking(item.trackingNumber, {
              currentStatus: item.result.shipment.currentStatus,
              lastCheckedAt: item.result.trackingMeta?.verifiedAt || new Date().toISOString(),
              carrierCode: item.result.carrier.code,
              transportMode: item.result.shipment.transportMode,
            })
          }
          if (user?.id) await persistStore(store)
          setSaved({ shipments: store.getSavedShipments(), error: '' })
        }
      } catch (error) {
        if (!cancelled) {
          setSaved((current) => ({ ...current, error: error.message }))
          setErrorMessage(error.message)
        }
      }

      try {
        const availableCarriers = await fetchCarriers()
        if (!cancelled) setCarriers(availableCarriers)
      } catch (error) {
        if (!cancelled) setCarrierError(error.message)
      }
    }

    loadInitialData()
    return () => {
      cancelled = true
    }
  }, [authLoading, getStore, persistStore, user?.id])

  const displayedShipments = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase(language === 'fr' ? 'fr-FR' : 'en-GB')
    const filtered = saved.shipments
      .map((item) => withLatestTrackingData(item, trackingData))
      .filter((item) => {
        const currentStatus = getShipmentStatus(item)
        if (filter === 'archived' ? !item.archived : item.archived) return false
        if (filter === 'moving' && !MOVING_STATUSES.has(currentStatus)) return false
        if (filter === 'delivered' && currentStatus !== 'DELIVERED') return false
        if (filter === 'attention' && !ATTENTION_STATUSES.has(currentStatus)) return false
        if (carrierFilter && (item.carrierCode || item.result?.carrier?.code) !== carrierFilter) return false
        if (!needle) return true
        const searchable = [
          item.trackingNumber,
          item.label,
          item.result?.shipment?.origin?.city,
          item.result?.shipment?.destination?.city,
          item.result?.carrier?.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase(language === 'fr' ? 'fr-FR' : 'en-GB')
        return searchable.includes(needle)
      })
    return sortSavedShipments(filtered, sortBy, language === 'fr' ? 'fr-FR' : 'en-GB')
  }, [carrierFilter, filter, language, query, saved.shipments, sortBy, trackingData])

  async function refreshShipments() {
    if (!saved.shipments.length || refreshLock.current) return
    refreshLock.current = true
    setLoading(true)
    showFeedback('')
    setErrorMessage('')

    try {
      const results = await loadTrackingRecords(saved.shipments)
      setTrackingData(Object.fromEntries(results.map((item) => [item.trackingNumber, item])))
      const successful = results.filter((item) => item.result)
      const failed = results.length - successful.length

      if (!successful.length) {
        setErrorMessage(t.refreshFailed)
        return
      }

      const store = getStore()
      const preferences = store.getPreferences()
      const currentlySaved = new Set(
        store.getSavedShipments().map((item) => item.trackingNumber),
      )
      for (const item of results) {
        if (!item.result || !currentlySaved.has(item.trackingNumber)) continue
        const previousStatus =
          trackingData[item.trackingNumber]?.result?.shipment?.currentStatus || item.currentStatus
        const currentStatus = item.result.shipment.currentStatus
        notifyStatusChange(item, previousStatus, currentStatus, preferences, t, alertsEnabled)
        store.saveTracking(item.trackingNumber, {
          currentStatus,
          lastCheckedAt: item.result.trackingMeta?.verifiedAt || new Date().toISOString(),
          carrierCode: item.result.carrier.code,
          transportMode: item.result.shipment.transportMode,
        })
      }
      await persistStore(store)
      setSaved({ shipments: store.getSavedShipments(), error: '' })
      showFeedback(
        failed
          ? `${successful.length} ${t.partialRefresh}`
          : t.refreshed,
      )
      if (failed) setErrorMessage(t.refreshSomeFailed)
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      refreshLock.current = false
      setLoading(false)
    }
  }

  async function refreshSingleShipment(shipment) {
    if (refreshLock.current) return
    refreshLock.current = true
    setRefreshingNumbers((current) => new Set(current).add(shipment.trackingNumber))
    setErrorMessage('')
    showFeedback('')

    try {
      const [item] = await loadTrackingRecords([shipment])
      if (!item.result) {
        setTrackingData((current) => ({ ...current, [item.trackingNumber]: item }))
        setErrorMessage(item.error?.message || t.refreshFailed)
        return
      }

      const store = getStore()
      const currentShipment = store
        .getSavedShipments()
        .find((savedShipment) => savedShipment.trackingNumber === item.trackingNumber)
      if (!currentShipment) return

      const previousStatus =
        trackingData[item.trackingNumber]?.result?.shipment?.currentStatus || item.currentStatus
      const currentStatus = item.result.shipment.currentStatus
      notifyStatusChange(item, previousStatus, currentStatus, store.getPreferences(), t, alertsEnabled)
      const shipments = store.saveTracking(item.trackingNumber, {
        currentStatus,
        lastCheckedAt: item.result.trackingMeta?.verifiedAt || new Date().toISOString(),
        carrierCode: item.result.carrier.code,
        transportMode: item.result.shipment.transportMode,
      })
      await persistStore(store)
      setTrackingData((current) => ({ ...current, [item.trackingNumber]: item }))
      setSaved({ shipments, error: '' })
      showFeedback(t.refreshed)
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      refreshLock.current = false
      setRefreshingNumbers((current) => {
        const updated = new Set(current)
        updated.delete(shipment.trackingNumber)
        return updated
      })
    }
  }

  useEffect(() => {
    refreshHandler.current = refreshShipments
  })

  useEffect(() => {
    if (!autoRefreshMinutes || !saved.shipments.length) return undefined

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshHandler.current?.()
    }, autoRefreshMinutes * 60 * 1000)

    return () => window.clearInterval(intervalId)
  }, [autoRefreshMinutes, saved.shipments.length])

  async function addShipments(event) {
    event.preventDefault()
    const numbers = [...new Set(
      trackingNumbers
        .split(/[\s,;]+/)
        .map((number) => number.trim().toUpperCase())
        .filter(Boolean),
    )]

    if (!numbers.length) {
      setErrorMessage(t.numberRequired)
      return
    }
    if (numbers.length > 10) {
      setErrorMessage(t.tooManyNumbers)
      return
    }

    setLoading(true)
    setErrorMessage('')
    showFeedback('')
    const results = await loadTrackingRecords(
      numbers.map((trackingNumber) => ({ trackingNumber, label: '' })),
    )
    const successful = results.filter((item) => item.result)
    const failed = results.filter((item) => item.error)
    const latestQuota = [...results]
      .reverse()
      .find((item) => item.result?.quota)?.result.quota
    if (latestQuota) setCustomerQuota(latestQuota)

    try {
      const store = getStore()
      let updated = store.getSavedShipments()
      for (const item of successful) {
        updated = store.saveTracking(item.trackingNumber, {
          currentStatus: item.result.shipment.currentStatus,
          lastCheckedAt: item.result.trackingMeta?.verifiedAt || new Date().toISOString(),
          carrierCode: item.result.carrier.code,
          transportMode: item.result.shipment.transportMode,
        })
      }
      await persistStore(store)
      setSaved({ shipments: updated, error: '' })
      setTrackingData((current) => ({
        ...current,
        ...Object.fromEntries(results.map((item) => [item.trackingNumber, item])),
      }))
      if (successful.length) {
        const countLabel = successful.length === 1 ? t.parcelCountSingle : t.parcelCount
        showFeedback(`${successful.length} ${countLabel}`)
        setTrackingNumbers('')
      }
      if (failed.length) {
        setErrorMessage(
          successful.length
            ? `${failed.length} ${language === 'fr' ? 'numéro(s) non trouvé(s).' : 'number(s) not found.'}`
            : t.batchError,
        )
      }
    } catch (error) {
      setErrorMessage(error.message || t.trackingError)
    } finally {
      setLoading(false)
    }
  }

  async function removeShipment(trackingNumber) {
    try {
      const store = getStore()
      const shipments = store.removeTracking(trackingNumber)
      await persistStore(store)
      setSaved({ shipments, error: '' })
      setTrackingData((current) => {
        const updated = { ...current }
        delete updated[trackingNumber]
        return updated
      })
      showFeedback(t.removedFeedback)
      setErrorMessage('')
    } catch (error) {
      setErrorMessage(error.message)
    }
  }

  async function renameShipment(trackingNumber, label) {
    try {
      const store = getStore()
      setSaved({ shipments: store.renameTracking(trackingNumber, label), error: '' })
      await persistStore(store)
      setErrorMessage('')
    } catch (error) {
      setErrorMessage(error.message)
    }
  }

  async function toggleShipmentPin(item) {
    const pinned = !item.pinned
    try {
      const store = getStore()
      setSaved({ shipments: store.setPinnedTracking(item.trackingNumber, pinned), error: '' })
      await persistStore(store)
      setErrorMessage('')
      showFeedback(pinned ? t.shipmentPinned : t.shipmentUnpinned)
    } catch (error) {
      setErrorMessage(error.message)
    }
  }

  async function toggleShipmentArchive(item) {
    const archived = !item.archived
    try {
      const store = getStore()
      const shipments = store.setArchivedTracking(item.trackingNumber, archived)
      await persistStore(store)
      setSaved({ shipments, error: '' })
      if (archived && filter !== 'archived') setCarrierFilter('')
      if (!archived && filter === 'archived') setFilter('all')
      setErrorMessage('')
      showFeedback(archived ? t.shipmentArchived : t.shipmentRestored)
    } catch (error) {
      setErrorMessage(error.message)
    }
  }

  async function copyTrackingNumber(trackingNumber) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error(t.clipboardUnavailable)
      await navigator.clipboard.writeText(trackingNumber)
      setErrorMessage('')
      showFeedback(t.copiedNumber)
    } catch (error) {
      setErrorMessage(error.message || t.clipboardUnavailable)
    }
  }

  function exportBackup() {
    try {
      const backup = getStore().exportData()
      const file = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = `atlas-suivis-${new Date().toISOString().slice(0, 10)}.json`
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setErrorMessage('')
      showFeedback(t.backupExported)
    } catch (error) {
      setErrorMessage(error.message)
    }
  }

  function exportCsv() {
    if (!saved.shipments.length) {
      setErrorMessage(t.noShipmentsToExport)
      return
    }

    try {
      const rows = saved.shipments.map((item) => withLatestTrackingData(item, trackingData))
      const csv = formatShipmentCsv(rows, {
        language,
        headers: t.reportHeaders,
        statusLabels: t.status,
        transportModeLabels: t.transportModes,
        unknownStatus: t.unknownStatus,
      })
      const file = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = `atlas-shipment-report-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setErrorMessage('')
      showFeedback(t.reportExported)
    } catch (error) {
      setErrorMessage(error.message)
    }
  }

  async function clearAllShipments() {
    if (!saved.shipments.length || !window.confirm(t.clearAllConfirm)) return

    try {
      const store = getStore()
      const shipments = store.clearShipments()
      await persistStore(store)
      setSaved({ shipments, error: '' })
      setTrackingData({})
      setErrorMessage('')
      showFeedback(t.shipmentsCleared)
    } catch (error) {
      setErrorMessage(error.message)
    }
  }

  async function importBackup(event) {
    const file = event.target.files?.[0]
    if (!file) return

    try {
      if (file.size > 1024 * 1024) {
        throw new Error(t.backupImportFailed)
      }
      const data = JSON.parse(await file.text())
      const store = getStore()
      const shipments = store.importShipments(data)
      setSaved({ shipments, error: '' })
      const results = await loadTrackingRecords(shipments)
      setTrackingData(Object.fromEntries(results.map((item) => [item.trackingNumber, item])))
      for (const item of results) {
        if (!item.result) continue
        store.saveTracking(item.trackingNumber, {
          currentStatus: item.result.shipment.currentStatus,
          lastCheckedAt: item.result.trackingMeta?.verifiedAt || new Date().toISOString(),
          carrierCode: item.result.carrier.code,
          transportMode: item.result.shipment.transportMode,
        })
      }
      await persistStore(store)
      setSaved({ shipments: store.getSavedShipments(), error: '' })
      setErrorMessage('')
      showFeedback(t.backupImported)
    } catch (error) {
      setErrorMessage(error instanceof SyntaxError ? t.backupImportFailed : error.message)
    } finally {
      event.target.value = ''
    }
  }

  async function changeNotificationPreference(enabled) {
    if (enabled && !('Notification' in window)) {
      setErrorMessage(t.notificationsUnsupported)
      return
    }

    if (enabled && Notification.permission !== 'granted') {
      let permission
      try {
        permission = await Notification.requestPermission()
      } catch (error) {
        setErrorMessage(error.message)
        return
      }
      if (permission !== 'granted') {
        setErrorMessage(t.notificationsDenied)
        return
      }
    }

    try {
      const store = getStore()
      store.updatePreferences({ browserNotifications: enabled })
      await persistStore(store)
      setNotificationsEnabled(enabled)
      setErrorMessage('')
      showFeedback(enabled ? t.notificationsActive : t.notificationsDisabled)
    } catch (error) {
      setErrorMessage(error.message)
    }
  }

  async function changeAutoRefresh(value) {
    const minutes = Number(value)
    try {
      const store = getStore()
      store.updatePreferences({ autoRefreshMinutes: minutes })
      await persistStore(store)
      setAutoRefreshMinutes(minutes)
      setErrorMessage('')
      showFeedback(minutes ? t.autoRefreshEnabled : t.autoRefreshDisabled)
    } catch (error) {
      setErrorMessage(error.message)
    }
  }

  const activeShipments = saved.shipments.filter((item) => !item.archived)
  const archivedCount = saved.shipments.filter((item) => item.archived).length
  const deliveredCount = activeShipments.filter(
    (item) => getShipmentStatus(withLatestTrackingData(item, trackingData)) === 'DELIVERED',
  ).length
  const movingCount = activeShipments.filter((item) =>
    MOVING_STATUSES.has(getShipmentStatus(withLatestTrackingData(item, trackingData))),
  ).length
  const attentionCount = activeShipments.filter((item) =>
    ATTENTION_STATUSES.has(getShipmentStatus(withLatestTrackingData(item, trackingData))),
  ).length
  const filters = [
    ['all', t.filterAll, activeShipments.length],
    ['moving', t.filterMoving, movingCount],
    ['delivered', t.filterDelivered, deliveredCount],
    ['attention', t.filterAttention, attentionCount],
    ['archived', t.filterArchived, archivedCount],
  ]

  return (
    <div className="account-page">
      <SiteHeader />
      <main className="account-main">
        <section className="account-intro">
          <div>
            <p className="eyebrow">{t.accountEyebrow}</p>
            <h1>{t.accountTitle}</h1>
            <p className="account-description">{t.accountDescription}</p>
          </div>
          <div className="account-auth-status">
            {authLoading ? (
              <p>{t.authWorking}</p>
            ) : user ? (
              <>
                <span>{t.authSignedInAs}</span>
                <strong>{user.email}</strong>
                <button type="button" onClick={signOutAccount} disabled={authWorking}>
                  {authWorking ? t.authWorking : t.authSignOutAction}
                </button>
              </>
            ) : (
              <>
                <p>{t.localOnly}</p>
                <Link to="/login">{t.authSyncLink}</Link>
              </>
            )}
          </div>
        </section>

        <section className="account-metrics" aria-label={t.accountEyebrow}>
          <div>
            <span className="metric-value">{saved.shipments.length}</span>
            <span className="metric-label">
              {saved.shipments.length === 1 ? t.parcelCountSingle : t.parcelCount}
            </span>
          </div>
          <div>
            <span className="metric-value">{movingCount}</span>
            <span className="metric-label">{t.onTheWay}</span>
          </div>
          <div>
            <span className="metric-value">{deliveredCount}</span>
            <span className="metric-label">{t.delivered}</span>
          </div>
          <div>
            <span className="metric-value metric-attention">{attentionCount}</span>
            <span className="metric-label">{t.needsAttention}</span>
          </div>
        </section>

        <section className="account-panel add-tracking-panel">
          <div className="panel-heading">
            <div>
              <p className="section-kicker">{t.addTracking}</p>
              <h2>{t.addShipments}</h2>
            </div>
            <span className="panel-index">01</span>
          </div>
          <form className="multi-tracking-form" onSubmit={addShipments}>
            <label className="visually-hidden" htmlFor="multi-tracking-numbers">{t.multiplePlaceholder}</label>
            <textarea
              id="multi-tracking-numbers"
              value={trackingNumbers}
              onChange={(event) => setTrackingNumbers(event.target.value)}
              placeholder={t.multiplePlaceholder}
              rows={2}
            />
            <div className="form-action-row">
              <span>
                {publicSettings?.trackingQuotaEnabled && customerQuota
                  ? t.monthlyTrackingQuota(customerQuota.used, customerQuota.monthly_limit)
                  : t.addLimit}
              </span>
              <button
                type="submit"
                disabled={loading || refreshingNumbers.size > 0 || !trackingNumbers.trim()}
              >
                {loading ? t.refreshing : t.addShipments}
              </button>
            </div>
          </form>
        </section>

        <section className="account-panel parcel-list-panel" aria-labelledby="parcel-list-title">
          <div className="parcel-list-heading">
            <div>
              <p className="section-kicker">{t.accountEyebrow}</p>
              <h2 id="parcel-list-title">{t.historyTitle}</h2>
            </div>
            <button
              className="refresh-button"
              type="button"
              onClick={refreshShipments}
              disabled={loading || refreshingNumbers.size > 0 || !saved.shipments.length}
            >
              <span aria-hidden="true">↻</span>
              {loading ? t.refreshing : t.refreshShipments}
            </button>
          </div>

          <div className="parcel-controls">
            <div className="filter-tabs" role="group" aria-label={t.historyTitle}>
              {filters.map(([key, label, count]) => (
                <button
                  type="button"
                  key={key}
                  className={filter === key ? 'filter-tab filter-tab-active' : 'filter-tab'}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {label}
                  <span className="filter-count">{count}</span>
                </button>
              ))}
            </div>
            <div className="parcel-list-tools">
              <label className="parcel-sort">
                <span>{t.sortLabel}</span>
                <select
                  value={sortBy}
                  onChange={(event) => setSortBy(event.target.value)}
                  aria-label={t.sortLabel}
                >
                  <option value="recent">{t.sortRecent}</option>
                  <option value="latest-update">{t.sortLatestUpdate}</option>
                  <option value="tracking-number">{t.sortTrackingNumber}</option>
                </select>
              </label>
              <label className="parcel-sort">
                <span>{t.carrierFilter}</span>
                <select
                  value={carrierFilter}
                  onChange={(event) => setCarrierFilter(event.target.value)}
                  aria-label={t.carrierFilter}
                >
                  <option value="">{t.allCarriers}</option>
                  {CARRIER_CATALOG.map((carrier) => (
                    <option key={carrier.code} value={carrier.code}>{carrier.name}</option>
                  ))}
                </select>
              </label>
              <label className="parcel-search">
                <span className="visually-hidden">{t.trackingNumber}</span>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={language === 'fr' ? 'Rechercher dans mes colis' : 'Search my parcels'}
                />
              </label>
            </div>
          </div>

          <div className="backup-actions">
            <button type="button" onClick={exportBackup}>
              {t.exportBackup}
            </button>
            <button type="button" onClick={exportCsv} disabled={!saved.shipments.length}>
              {t.exportCsv}
            </button>
            <label className="backup-import-button">
              {t.importBackup}
              <input
                type="file"
                accept="application/json,.json"
                aria-label={`${t.importBackup} (${t.importBackupHint})`}
                onChange={importBackup}
              />
            </label>
            <span>{t.importBackupHint}</span>
            <button
              className="clear-all-button"
              type="button"
              onClick={clearAllShipments}
              disabled={!saved.shipments.length}
            >
              {t.clearAll}
            </button>
          </div>

          {errorMessage && (
            <p className="account-feedback account-feedback-error" role="alert">
              {errorMessage}
            </p>
          )}
          {feedback && (
            <p className="account-feedback" role="status">
              {feedback}
            </p>
          )}

          {displayedShipments.length ? (
            <div className="saved-shipment-list">
              {displayedShipments.map((item) => {
                const shipment = item.result?.shipment
                const status = getShipmentStatus(item)
                const latestEvent = getLatestTrackingEvent(item.result?.events)
                return (
                  <article className="saved-shipment" key={item.trackingNumber}>
                    <div className="saved-shipment-main">
                      <div className="saved-shipment-title">
                        <input
                          className="shipment-nickname"
                          aria-label={`${t.renamePlaceholder}: ${item.trackingNumber}`}
                          defaultValue={item.label}
                          placeholder={t.renamePlaceholder}
                          maxLength={60}
                          onBlur={(event) => {
                            if (event.target.value !== item.label) {
                              renameShipment(item.trackingNumber, event.target.value)
                            }
                          }}
                        />
                        <span className="saved-tracking-number">{item.trackingNumber}</span>
                      </div>
                      {status && (
                        <span className={`status-badge status-${status}`}>
                          <span className="status-dot" aria-hidden="true" />
                          {t.status[status] || status}
                        </span>
                      )}
                    </div>
                    {shipment && (
                      <p className="saved-route">
                        {formatPlace(shipment.origin, language)} <span aria-hidden="true">→</span>{' '}
                        {formatPlace(shipment.destination, language)}
                      </p>
                    )}
                    {(shipment?.transportMode || item.transportMode) && (
                      <p className="saved-transport-mode">
                        {t.transportModes[shipment?.transportMode || item.transportMode] ||
                          t.transportModes.other}
                      </p>
                    )}
                    {item.result && (
                      <div className="saved-latest-update">
                        <span className="latest-update-label">{t.latestCarrierUpdate}</span>
                        {latestEvent ? (
                          <>
                            <span className="latest-update-description">
                              {(language === 'en' && latestEvent.statusDescriptionEn) ||
                                latestEvent.statusDescription ||
                                t.unknownStatus}
                            </span>
                            <span className="latest-update-meta">
                              <time dateTime={latestEvent.timestamp}>
                                {Number.isNaN(Date.parse(latestEvent.timestamp))
                                  ? t.unknownStatus
                                  : new Intl.DateTimeFormat(
                                      language === 'fr' ? 'fr-FR' : 'en-GB',
                                      { dateStyle: 'medium', timeStyle: 'short' },
                                    ).format(new Date(latestEvent.timestamp))}
                              </time>
                              {latestEvent.location && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  {formatPlace(latestEvent.location, language)}
                                </>
                              )}
                            </span>
                          </>
                        ) : (
                          <span className="latest-update-meta">{t.noCarrierUpdate}</span>
                        )}
                      </div>
                    )}
                    {item.lastCheckedAt && !Number.isNaN(Date.parse(item.lastCheckedAt)) && (
                      <p className="saved-check-time">
                        {t.lastVerified}:{' '}
                        <time dateTime={item.lastCheckedAt}>
                          {new Intl.DateTimeFormat(
                            language === 'fr' ? 'fr-FR' : 'en-GB',
                            { dateStyle: 'medium', timeStyle: 'short' },
                          ).format(new Date(item.lastCheckedAt))}
                        </time>
                      </p>
                    )}
                    {item.result && (
                      <p className="saved-freshness">
                        {isTrackingDataStale({
                          lastUpdateAt: latestEvent?.timestamp,
                          verifiedAt: item.result.trackingMeta?.verifiedAt,
                          freshnessThresholdHours:
                            item.result.trackingMeta?.freshnessThresholdHours ??
                            publicSettings?.freshnessThresholdHours,
                        })
                          ? t.trackingDataStale
                          : t.trackingDataFresh}
                      </p>
                    )}
                    {item.error && <p className="saved-shipment-error">{item.error.message}</p>}
                    <div className="saved-shipment-actions">
                      <button
                        type="button"
                        disabled={loading || refreshingNumbers.size > 0}
                        onClick={() => refreshSingleShipment(item)}
                      >
                        {refreshingNumbers.has(item.trackingNumber) ? t.refreshing : t.refreshShipment}
                      </button>
                      <button
                        className={item.pinned ? 'shipment-pin-button shipment-pin-active' : 'shipment-pin-button'}
                        type="button"
                        aria-pressed={Boolean(item.pinned)}
                        onClick={() => toggleShipmentPin(item)}
                      >
                        {item.pinned ? t.unpinShipment : t.pinShipment}
                      </button>
                      <button type="button" onClick={() => toggleShipmentArchive(item)}>
                        {item.archived ? t.restoreParcel : t.archiveParcel}
                      </button>
                      <button
                        type="button"
                        aria-label={`${t.copyTrackingNumber}: ${item.trackingNumber}`}
                        onClick={() => copyTrackingNumber(item.trackingNumber)}
                      >
                        {t.copyTrackingNumber}
                      </button>
                      <Link to={`/track/${encodeURIComponent(item.trackingNumber)}`}>
                        {t.viewTracking} <span aria-hidden="true">→</span>
                      </Link>
                      <button type="button" onClick={() => removeShipment(item.trackingNumber)}>
                        {t.removeParcel}
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : saved.shipments.length ? (
            <div className="empty-parcels">
              <p>{t.filterNoResults}</p>
              <button
                className="clear-parcel-filters"
                type="button"
                onClick={() => {
                  setQuery('')
                  setFilter('all')
                }}
              >
                {t.clearFilters}
              </button>
            </div>
          ) : (
            <div className="empty-parcels">
              <h3>{t.emptyTitle}</h3>
              <p>{t.emptyDescription}</p>
            </div>
          )}
        </section>

        <div className="account-secondary-grid">
          <section className="account-panel preferences-panel">
            <p className="section-kicker">ATLAS</p>
            <h2>{t.preferencesTitle}</h2>
            <label className="preference-row">
              <span>
                <strong>{t.languageLabel}</strong>
                <small>{language === 'fr' ? 'Français / English' : 'English / Français'}</small>
              </span>
              <select
                value={language}
                onChange={(event) => changeLanguage(event.target.value)}
                aria-label={t.languageLabel}
              >
                <option value="fr">Français</option>
                <option value="en">English</option>
              </select>
            </label>
            <label className="preference-row">
              <span>
                <strong>{t.autoRefreshTitle}</strong>
                <small>{t.autoRefreshDescription}</small>
              </span>
              <select
                value={autoRefreshMinutes}
                onChange={(event) => changeAutoRefresh(event.target.value)}
                aria-label={t.autoRefreshTitle}
              >
                <option value={0}>{t.autoRefreshOff}</option>
                <option value={5}>{t.autoRefreshEvery} 5 {t.autoRefreshMinutes}</option>
                <option value={15}>{t.autoRefreshEvery} 15 {t.autoRefreshMinutes}</option>
                <option value={30}>{t.autoRefreshEvery} 30 {t.autoRefreshMinutes}</option>
              </select>
            </label>
            <div className="preference-row notification-row">
              <span>
                <strong>{t.browserNotifications}</strong>
                <small>{t.notificationsDescription}</small>
                {!alertsEnabled && publicSettings && <small>{t.alertsDisabledByAdmin}</small>}
              </span>
              <button
                className={notificationsEnabled ? 'toggle-switch toggle-switch-on' : 'toggle-switch'}
                type="button"
                role="switch"
                aria-checked={notificationsEnabled}
                aria-label={notificationsEnabled ? t.disableNotifications : t.enableNotifications}
                onClick={() => changeNotificationPreference(!notificationsEnabled)}
                disabled={!alertsEnabled}
              >
                <span />
              </button>
            </div>
          </section>

          <section className="account-panel information-panel">
            <p className="section-kicker">{t.carrierTitle}</p>
            <h2>{t.carrierDescription}</h2>
            {carrierError && <p className="saved-shipment-error" role="alert">{carrierError}</p>}
            <ul className="carrier-list" aria-label={t.carrierTitle}>
              {CARRIER_CATALOG.map((carrier) => {
                return (
                  <li key={carrier.code} title={carrier.name}>
                    <CarrierMark
                      code={carrier.code}
                      name={carrier.name}
                      showName={carrier.logoHasWordmark === false || !carrier.logoSrc}
                    />
                  </li>
                )
              })}
              {carriers
                .filter((carrier) => carrier.code !== 'demo' && !CARRIER_CATALOG.some((brand) => brand.code === carrier.code))
                .map((carrier) => (
                  <li key={carrier.code} title={carrier.name}>
                    <CarrierMark code={carrier.code} name={carrier.name} showName />
                  </li>
                ))}
            </ul>
          </section>
        </div>

        <section className="support-section">
          <div>
            <p className="section-kicker">{t.supportTitle}</p>
            <h2>{t.supportDescription}</h2>
          </div>
          <details>
            <summary>{language === 'fr' ? 'Pourquoi mon colis n’apparaît-il pas ?' : 'Why can’t I find my parcel?'}</summary>
            <p>{language === 'fr'
              ? 'Vérifiez que le numéro ne contient pas d’espace et qu’il s’agit bien d’un numéro de suivi fourni par le vendeur.'
              : 'Check that the number has no extra spaces and was provided by the sender as a tracking number.'}</p>
          </details>
        </section>
      </main>
      <footer className="site-footer account-footer">
        <span>ATLAS <span className="footer-divider">/</span> {t.footerLabel}</span>
        <span>{t.footerTagline}</span>
      </footer>
    </div>
  )
}
