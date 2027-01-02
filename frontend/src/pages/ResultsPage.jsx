import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { fetchTracking } from '../api.js'
import { useAuth } from '../authContext.js'
import CarrierMark from '../components/CarrierMark.jsx'
import TrackingGlobe from '../components/TrackingGlobe.jsx'
import SiteHeader from '../components/SiteHeader.jsx'
import SupportChat from '../components/SupportChat.jsx'
import Timeline from '../components/Timeline.jsx'
import { useLocale } from '../localeContext.js'
import { getCustomerStore } from '../services/customerStore.js'
import { loadCustomerAccount, saveCustomerAccount } from '../services/customerAccount.js'
import { formatPlace } from '../utils/formatPlace.js'
import { getLatestTrackingEvent } from '../utils/trackingEvents.js'
import { isTrackingDataStale } from '../utils/trackingFreshness.js'
import { resolveGlobeLocation } from '../utils/resolveGlobeLocation.js'
import './ResultsPage.css'

const API_BASE = import.meta.env.VITE_API_URL || ''

function readSavedTracking(number, userId = '') {
  try {
    const saved = getCustomerStore(userId)
      .getSavedShipments()
      .some((item) => item.trackingNumber === number)
    return { number, saved, error: '' }
  } catch (error) {
    return { number, saved: false, error: error.message }
  }
}

export default function ResultsPage() {
  const { number } = useParams()
  const { t, language } = useLocale()
  const { user, loading: authLoading } = useAuth()
  const [result, setResult] = useState(null)
  const [saveState, setSaveState] = useState(() => readSavedTracking(number, user?.id || ''))
  const [saveNotice, setSaveNotice] = useState({ number, message: '' })
  const [saveWorking, setSaveWorking] = useState(false)
  const [actionMessage, setActionMessage] = useState('')
  const [historyError, setHistoryError] = useState('')
  const isSaved = saveState.number === number && saveState.saved
  const saveError = saveState.error
  const saveMessage = saveNotice.number === number ? saveNotice.message : ''

  useEffect(() => {
    if (authLoading) return undefined
    let cancelled = false
    async function loadSavedTracking() {
      try {
        const store = getCustomerStore(user?.id || '')
        if (user?.id) {
          const remote = await loadCustomerAccount(user.id)
          if (remote) store.importShipments({ app: 'atlas-tracking', version: 1, shipments: remote.shipments })
          await saveCustomerAccount(user.id, store)
        }
        if (!cancelled) {
          const saved = store.getSavedShipments().some((item) => item.trackingNumber === number)
          setSaveState({ number, saved, error: '' })
        }
      } catch (error) {
        if (!cancelled) setSaveState({ number, saved: false, error: error.message })
      }
    }
    loadSavedTracking()
    return () => {
      cancelled = true
    }
  }, [authLoading, number, user?.id])

  useEffect(() => {
    if (authLoading) return undefined
    let cancelled = false
    fetchTracking(number)
      .then((data) => {
        if (!cancelled) {
          setResult({ number, data, error: null })
          try {
            getCustomerStore(user?.id || '').recordRecentTracking(number, data.shipment.currentStatus)
            setHistoryError('')
          } catch (error) {
            setHistoryError(error.message)
          }
        }
      })
      .catch((error) => {
        if (!cancelled) setResult({ number, data: null, error })
      })
    return () => {
      cancelled = true
    }
  }, [authLoading, number, user?.id])

  async function toggleSavedTracking() {
    setSaveWorking(true)
    try {
      const store = getCustomerStore(user?.id || '')
      if (isSaved) {
        store.removeTracking(number)
        setSaveState({ number, saved: false, error: '' })
        setSaveNotice({ number, message: t.removedFeedback })
      } else {
        store.saveTracking(number, {
          currentStatus: status,
          carrierCode: state.data?.carrier?.code || '',
          transportMode: shipment?.transportMode,
          lastCheckedAt: trackingMeta?.verifiedAt || null,
        })
        setSaveState({ number, saved: true, error: '' })
        setSaveNotice({ number, message: t.savedFeedback })
      }
      if (user?.id) await saveCustomerAccount(user.id, store)
    } catch (error) {
      setSaveState({ number, saved: isSaved, error: error.message })
    } finally {
      setSaveWorking(false)
    }
  }

  const state =
    result && result.number === number
      ? { loading: false, data: result.data, error: result.error }
      : { loading: true, data: null, error: null }

  const shipment = state.data?.shipment
  const latestEvent = getLatestTrackingEvent(state.data?.events)
  const trackingMeta = state.data?.trackingMeta
  const lastCarrierUpdateAt = latestEvent?.timestamp && Date.parse(latestEvent.timestamp)
  const trackingIsStale = isTrackingDataStale({
    lastUpdateAt: latestEvent?.timestamp,
    verifiedAt: trackingMeta?.verifiedAt,
    freshnessThresholdHours: trackingMeta?.freshnessThresholdHours,
  })
  const currentPosition =
    shipment?.currentPosition || resolveGlobeLocation(getLatestTrackingEvent(state.data?.events)?.location)
  const status = shipment?.currentStatus
  const statusTitle =
    status === 'DELIVERED'
      ? t.parcelArrived
      : status === 'EXCEPTION' || status === 'RETURNED'
        ? t.parcelNeedsUpdate
        : t.parcelOnWay
  const progressStages = [
    { key: 'received', label: t.progressReceived },
    { key: 'transit', label: t.progressTransit },
    { key: 'delivery', label: t.progressDelivery },
    { key: 'delivered', label: t.progressDelivered },
  ]
  const progressIndex =
    status === 'DELIVERED'
      ? 3
      : status === 'OUT_FOR_DELIVERY'
        ? 2
        : status === 'IN_TRANSIT'
          ? 1
          : 0

  async function copyTrackingValue(value, feedback) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error(t.clipboardUnavailable)
      await navigator.clipboard.writeText(value)
      setActionMessage(feedback)
    } catch (error) {
      setActionMessage(error.message || t.clipboardUnavailable)
    }
  }

  async function shareTracking() {
    const url = window.location.href
    try {
      if (navigator.share) {
        await navigator.share({ title: `Atlas · ${number}`, url })
        setActionMessage(t.sharedTracking)
        return
      }
      await copyTrackingValue(url, t.copiedLink)
    } catch (error) {
      setActionMessage(error.name === 'AbortError' ? t.shareCancelled : error.message)
    }
  }

  return (
    <div className="results-page">
      <SiteHeader />

      <main className="results">
        <div className="results-heading">
          <p className="eyebrow">{t.resultEyebrow}</p>
          <h1>{t.resultTitle}</h1>
          <p className="tracking-number">
            {t.reference} <span>{number}</span>
          </p>
        </div>

        {state.loading && (
          <div className="results-message" role="status">
            <span className="loading-mark" aria-hidden="true" />
            <p>{t.loading}</p>
          </div>
        )}

        {state.error && (
          <div className="results-error" role="alert">
            <p className="error-title">
              {state.error.status === 404
                ? t.notFound
                : state.error.status === 400
                  ? t.invalidNumber
                  : t.unavailable}
            </p>
            <p>{state.error.message}</p>
            <Link to="/">{t.retry}</Link>
          </div>
        )}

        {historyError && (
          <p className="save-feedback-error" role="status">{historyError}</p>
        )}

        {state.data && (
          <div className="results-content">
            <section className="shipment-card" aria-labelledby="shipment-title">
              <div className="shipment-card-heading">
                <div>
                  <p className="section-kicker">{t.currentSituation}</p>
                  <h2 id="shipment-title">{statusTitle}</h2>
                </div>
                <span className={`status-badge status-${status}`}>
                  <span className="status-dot" aria-hidden="true" />
                  {t.status[status] ?? status}
                </span>
              </div>

              <div className="delivery-progress">
                <p className="section-kicker">{t.deliveryProgress}</p>
                {(status === 'EXCEPTION' || status === 'RETURNED') && (
                  <p className="progress-alert" role="status">
                    {status === 'RETURNED' ? t.progressReturned : t.progressException}
                  </p>
                )}
                <ol className="progress-steps">
                  {progressStages.map((stage, index) => (
                    <li
                      className={[
                        'progress-step',
                        index < progressIndex ? 'progress-step-complete' : '',
                        index === progressIndex ? 'progress-step-current' : '',
                      ].filter(Boolean).join(' ')}
                      key={stage.key}
                      aria-current={index === progressIndex ? 'step' : undefined}
                    >
                      <span className="progress-marker" aria-hidden="true">
                        {index < progressIndex ? '✓' : index + 1}
                      </span>
                      <span className="progress-label">{stage.label}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="route-grid">
                <div className="route-stop">
                  <span className="route-label">{t.origin}</span>
                  <span className="route-place">{formatPlace(shipment.origin, language)}</span>
                </div>
                <span className="route-connector" aria-hidden="true">
                  <span />
                </span>
                <div className="route-stop route-destination">
                  <span className="route-label">{t.destination}</span>
                  <span className="route-place">{formatPlace(shipment.destination, language)}</span>
                </div>
              </div>

              <TrackingGlobe
                className="shipment-globe"
                origin={shipment.origin}
                destination={shipment.destination}
                currentPosition={currentPosition}
                routeEvents={state.data.events}
                showControls
              />

              <div className="shipment-details">
                <div>
                  <span className="detail-label">{t.transportModeLabel}</span>
                  <span className="detail-value">
                    {t.transportModes[shipment.transportMode] || t.transportModes.other}
                  </span>
                </div>
                <div>
                  <span className="detail-label">{t.carrier}</span>
                  <span className="detail-value carrier-detail">
                    <CarrierMark
                      code={state.data.carrier.code}
                      name={state.data.carrier.name}
                    />
                    {state.data.carrier.name}
                  </span>
                </div>
                <div>
                  <span className="detail-label">{t.trackingReference}</span>
                  <span className="detail-value detail-number">{number}</span>
                </div>
              </div>
              <div className="tracking-confidence">
                <div>
                  <span>{t.trackingSource}</span>
                  <strong>
                    {trackingMeta?.sourceType === 'demo'
                      ? t.demoTrackingSource
                      : trackingMeta?.source || state.data.carrier.name}
                  </strong>
                </div>
                <div>
                  <span>{t.trackingEstimate}</span>
                  <strong>
                    {trackingMeta?.estimatedDelivery
                      ? new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : 'en-GB', {
                          dateStyle: 'long',
                        }).format(new Date(`${trackingMeta.estimatedDelivery}T00:00:00`))
                      : t.trackingEstimateUnavailable}
                  </strong>
                </div>
                <div className={trackingIsStale ? 'tracking-freshness tracking-freshness-stale' : 'tracking-freshness'}>
                  <span>{trackingIsStale ? t.trackingDataStale : t.trackingDataFresh}</span>
                  <strong>
                    {Number.isFinite(lastCarrierUpdateAt)
                      ? new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : 'en-GB', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }).format(new Date(lastCarrierUpdateAt))
                      : t.noCarrierUpdate}
                  </strong>
                  {trackingMeta?.verifiedAt && (
                    <small>
                      {t.trackingVerifiedAt}:{' '}
                      {new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : 'en-GB', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }).format(new Date(trackingMeta.verifiedAt))}
                    </small>
                  )}
                </div>
              </div>
              <div className="tracking-save-row">
                <button
                  className="save-tracking-button"
                  type="button"
                  onClick={toggleSavedTracking}
                  disabled={saveWorking || authLoading}
                  aria-pressed={isSaved}
                >
                  {saveWorking ? t.authWorking : isSaved ? t.removeSavedTracking : t.saveTracking}
                </button>
                {(saveMessage || saveError) && (
                  <p className={saveError ? 'save-feedback save-feedback-error' : 'save-feedback'} role="status">
                    {saveError || saveMessage}
                  </p>
                )}
              </div>
              <div className="tracking-actions" aria-label={t.trackingReference}>
                <button type="button" onClick={() => copyTrackingValue(number, t.copiedNumber)}>
                  {t.copyTrackingNumber}
                </button>
                <button type="button" onClick={() => copyTrackingValue(window.location.href, t.copiedLink)}>
                  {t.copyTrackingLink}
                </button>
                <button type="button" onClick={shareTracking}>
                  {t.shareTracking}
                </button>
                <button type="button" onClick={() => window.print()}>
                  {t.printTracking}
                </button>
                {actionMessage && <span className="tracking-action-feedback" role="status">{actionMessage}</span>}
              </div>
            </section>

            <section className="timeline-section" aria-labelledby="timeline-title">
              <div className="timeline-heading">
                <div>
                  <p className="section-kicker">{t.routeSteps}</p>
                  <h2 id="timeline-title">{t.historyTitle}</h2>
                </div>
                <span className="event-count">
                  {state.data.events.length} {state.data.events.length === 1 ? t.step : t.steps}
                </span>
              </div>
              <Timeline events={state.data.events} language={language} emptyLabel={t.noEvents} />
            </section>

            {state.data.attachments?.length > 0 && (
              <section className="shipment-documents" aria-labelledby="shipment-documents-title">
                <div>
                  <p className="section-kicker">{t.shipmentDocuments}</p>
                  <h2 id="shipment-documents-title">{t.shipmentDocumentsDescription}</h2>
                </div>
                <ul>
                  {state.data.attachments.map((attachment) => (
                    <li key={attachment.id}>
                      {attachment.mediaType.startsWith('image/') && (
                        <img src={`${API_BASE}${attachment.url}`} alt={attachment.fileName} loading="lazy" />
                      )}
                      <a href={`${API_BASE}${attachment.url}`} target="_blank" rel="noreferrer">
                        <span>{attachment.fileName}</span>
                        <small>{attachment.mediaType === 'application/pdf' ? 'PDF' : t.imageFile}</small>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <SupportChat key={number} trackingNumber={number} />
          </div>
        )}
      </main>

      <footer className="site-footer results-footer">
        <span>ATLAS <span className="footer-divider">/</span> {t.footerLabel}</span>
        <span>{t.footerTagline}</span>
      </footer>
    </div>
  )
}
