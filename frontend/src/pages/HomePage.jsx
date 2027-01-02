import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { fetchDemoShipments } from '../api.js'
import TrackingGlobe from '../components/TrackingGlobe.jsx'
import SiteHeader from '../components/SiteHeader.jsx'
import { useLocale } from '../localeContext.js'
import { getCustomerStore } from '../services/customerStore.js'
import { formatPlace } from '../utils/formatPlace.js'
import './HomePage.css'

const DEMO_NUMBER = 'DEMO123456789'
const DEMO_ROUTE_COLORS = ['#365b49', '#a3543b', '#55728d', '#b27c45']

function readRecentTracking() {
  try {
    return { records: getCustomerStore().getRecentTracking(), error: '' }
  } catch (error) {
    return { records: [], error: error.message }
  }
}

export default function HomePage() {
  const [trackingNumber, setTrackingNumber] = useState('')
  const [recent, setRecent] = useState(readRecentTracking)
  const [demoFleet, setDemoFleet] = useState({
    open: false,
    loading: false,
    shipments: [],
    error: '',
  })
  const navigate = useNavigate()
  const { t, language } = useLocale()

  useEffect(() => {
    if (window.location.hash === '#demo-fleet') {
      document.getElementById('demo-fleet')?.scrollIntoView({ block: 'start' })
    }
  }, [])

  function removeRecentTracking(number) {
    try {
      setRecent({ records: getCustomerStore().removeRecentTracking(number), error: '' })
    } catch (error) {
      setRecent((current) => ({ ...current, error: error.message }))
    }
  }

  function clearRecentTracking() {
    if (!recent.records.length || !window.confirm(t.clearRecentConfirm)) return

    try {
      setRecent({ records: getCustomerStore().clearRecentTracking(), error: '' })
    } catch (error) {
      setRecent((current) => ({ ...current, error: error.message }))
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    const trimmed = trackingNumber.trim().toUpperCase()
    if (trimmed) navigate(`/track/${encodeURIComponent(trimmed)}`)
  }

  async function toggleDemoFleet() {
    if (demoFleet.open) {
      setDemoFleet((current) => ({ ...current, open: false }))
      return
    }
    if (demoFleet.shipments.length) {
      setDemoFleet((current) => ({ ...current, open: true }))
      return
    }

    setDemoFleet((current) => ({ ...current, loading: true, error: '' }))
    try {
      const shipments = await fetchDemoShipments()
      setDemoFleet({ open: true, loading: false, shipments, error: '' })
    } catch (error) {
      setDemoFleet((current) => ({
        ...current,
        loading: false,
        error: error.message || t.demoFleetError,
      }))
    }
  }

  return (
    <div className="home-page">
      <SiteHeader />

      <main>
        <section className="hero-section">
          <div className="hero-copy">
            <p className="eyebrow">{t.homeEyebrow}</p>
            <h1>{t.homeTitleFirst}<br />{t.homeTitleSecond}</h1>
            <p className="hero-description">
              {t.homeDescription}
            </p>

            <form className="tracking-form" onSubmit={handleSubmit}>
              <label htmlFor="tracking-number">{t.trackingNumber}</label>
              <div className="tracking-field">
                <input
                  id="tracking-number"
                  type="text"
                  placeholder={t.trackingPlaceholder}
                  value={trackingNumber}
                  onChange={(event) => setTrackingNumber(event.target.value)}
                  aria-label="Numéro de suivi"
                  autoComplete="off"
                />
                <button type="submit" disabled={!trackingNumber.trim()}>
                  <span>{t.followParcel}</span>
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M4 10h12m-5-5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </div>
              <p className="tracking-help">{t.trackingHelp}</p>
            </form>

            <div className="demo-hint">
              <span>{t.tryDemo}</span>
              <button type="button" onClick={() => setTrackingNumber(DEMO_NUMBER)}>
                {t.demoNumber}
              </button>
            </div>
          </div>

          <div className="globe-panel" aria-hidden="true">
            <TrackingGlobe className="hero-globe" />
            <span className="globe-caption">{t.globeCaption}</span>
          </div>
        </section>

        <section className="demo-fleet-section" id="demo-fleet" aria-labelledby="demo-fleet-title">
          <div className="demo-fleet-heading">
            <div>
              <p className="section-kicker">{t.demoFleetTitle}</p>
              <h2 id="demo-fleet-title">{t.demoFleetDescription}</h2>
            </div>
            <button type="button" onClick={toggleDemoFleet} disabled={demoFleet.loading}>
              {demoFleet.loading
                ? t.demoFleetLoading
                : demoFleet.open
                  ? t.demoFleetHide
                  : t.demoFleetShow}
            </button>
          </div>
          {demoFleet.error && <p className="demo-fleet-error" role="alert">{demoFleet.error}</p>}
          {demoFleet.open && (
            demoFleet.shipments.length ? (
              <div className="demo-fleet-content">
                <TrackingGlobe
                  className="demo-fleet-globe"
                  shipments={demoFleet.shipments}
                  showControls
                />
                <ul className="demo-fleet-list">
                  {demoFleet.shipments.map((record, index) => {
                    const { shipment } = record
                    return (
                      <li key={shipment.trackingNumber}>
                        <Link
                          to={`/track/${encodeURIComponent(shipment.trackingNumber)}`}
                          style={{ '--demo-route-color': DEMO_ROUTE_COLORS[index % DEMO_ROUTE_COLORS.length] }}
                        >
                          <span className="demo-fleet-route-dot" aria-hidden="true" />
                          <span className="demo-fleet-route-copy">
                            <span className="demo-fleet-mode">
                              {t.transportModes[shipment.transportMode] || t.transportModes.other}
                            </span>
                            <strong>{shipment.trackingNumber}</strong>
                            <span>
                              {formatPlace(shipment.origin, language)} → {formatPlace(shipment.destination, language)}
                            </span>
                          </span>
                          <span className={`demo-fleet-status status-${shipment.currentStatus}`}>
                            {t.status[shipment.currentStatus] || shipment.currentStatus}
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : (
              <p className="demo-fleet-empty" role="status">{t.demoFleetEmpty}</p>
            )
          )}
        </section>

        {(recent.records.length > 0 || recent.error) && (
          <section className="recent-section" aria-labelledby="recent-title">
            <div className="recent-heading">
              <div>
                <p className="section-kicker">{t.recentTitle}</p>
                <h2 id="recent-title">{t.recentDescription}</h2>
              </div>
              {recent.records.length > 0 && (
                <button type="button" onClick={clearRecentTracking}>
                  {t.clearRecent}
                </button>
              )}
            </div>
            {recent.error && <p className="recent-error" role="alert">{recent.error}</p>}
            <ul className="recent-list">
              {recent.records.map((record) => (
                <li className="recent-item" key={record.trackingNumber}>
                  <Link to={`/track/${encodeURIComponent(record.trackingNumber)}`}>
                    <span className="recent-status">
                      {t.status[record.currentStatus] || record.trackingNumber}
                    </span>
                    <span className="recent-number">{record.trackingNumber}</span>
                    <time dateTime={record.lastViewedAt}>
                      {new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : 'en-GB', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }).format(new Date(record.lastViewedAt))}
                    </time>
                  </Link>
                  <button
                    type="button"
                    aria-label={`${t.removeRecent}: ${record.trackingNumber}`}
                    onClick={() => removeRecentTracking(record.trackingNumber)}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="home-note" aria-label="À propos du suivi">
          <p className="home-note-title">{t.noteTitle}</p>
          <p>{t.noteDescription}</p>
        </section>
      </main>

      <footer className="site-footer">
        <span>ATLAS <span className="footer-divider">/</span> {t.footerLabel}</span>
        <span>{t.footerTagline}</span>
      </footer>
    </div>
  )
}
