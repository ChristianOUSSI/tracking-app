import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../authContext.js'
import CarrierMark from '../components/CarrierMark.jsx'
import SiteHeader from '../components/SiteHeader.jsx'
import TrackingGlobe from '../components/TrackingGlobe.jsx'
import { useLocale } from '../localeContext.js'
import { getLatestTrackingEvent } from '../utils/trackingEvents.js'
import { resolveGlobeLocation } from '../utils/resolveGlobeLocation.js'
import './AdminPage.css'

const API_BASE = import.meta.env.VITE_API_URL || ''
const SHIPMENT_STATUSES = [
  'PENDING',
  'INFO_RECEIVED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'EXCEPTION',
  'RETURNED',
]

async function adminRequest(path, { method = 'GET', body, csrfToken } = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
  const response = await fetch(`${API_BASE}/api/admin${path}`, {
    method,
    credentials: 'include',
    headers: {
      ...(body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    },
    ...(body ? { body: isFormData ? body : JSON.stringify(body) } : {}),
  })
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.message || 'Admin request failed.')
    error.status = response.status
    throw error
  }
  return data
}

function getPlace(place) {
  if (!place) return '—'
  return [place.city, place.country].filter(Boolean).join(', ') || '—'
}

export default function AdminPage() {
  const { t, language } = useLocale()
  const { supabase } = useAuth()
  const [configured, setConfigured] = useState(null)
  const [session, setSession] = useState(null)
  const [csrfToken, setCsrfToken] = useState('')
  const [overview, setOverview] = useState(null)
  const [users, setUsers] = useState([])
  const [audit, setAudit] = useState([])
  const [conversations, setConversations] = useState([])
  const [selectedConversationId, setSelectedConversationId] = useState('')
  const [selectedConversation, setSelectedConversation] = useState(null)
  const [supportReply, setSupportReply] = useState('')
  const [supportError, setSupportError] = useState('')
  const [supportFilter, setSupportFilter] = useState('all')
  const [adminSettings, setAdminSettings] = useState(null)
  const [quickRepliesDraft, setQuickRepliesDraft] = useState('')
  const [freshnessHoursDraft, setFreshnessHoursDraft] = useState('72')
  const [alertsEnabledDraft, setAlertsEnabledDraft] = useState(true)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [newUser, setNewUser] = useState({ username: '', password: '', role: 'operator' })
  const [passwordResets, setPasswordResets] = useState({})
  const [mapShipmentNumber, setMapShipmentNumber] = useState('')
  const [mapPositionDraft, setMapPositionDraft] = useState(null)
  const [trackingSourceDraft, setTrackingSourceDraft] = useState('')
  const [estimatedDeliveryDraft, setEstimatedDeliveryDraft] = useState('')
  const [shipmentAttachments, setShipmentAttachments] = useState([])
  const [attachmentFile, setAttachmentFile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [statusRetry, setStatusRetry] = useState(0)
  const [working, setWorking] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [feedback, setFeedback] = useState('')
  const attachmentRequestRef = useRef('')
  const mapShipment = overview?.shipments.find((shipment) => shipment.trackingNumber === mapShipmentNumber) || null
  const mapPosition = mapPositionDraft || mapShipment?.currentPosition ||
    resolveGlobeLocation(getLatestTrackingEvent(mapShipment?.events)?.location)

  const loadDashboard = useCallback(async (activeSession) => {
    setLoading(true)
    setErrorMessage('')
    try {
      const [dashboard, userData, auditData, conversationData, settingsData] = await Promise.all([
        adminRequest('/overview'),
        activeSession.user.role === 'admin' ? adminRequest('/users') : Promise.resolve({ users: [] }),
        activeSession.user.role === 'viewer' ? Promise.resolve(null) : adminRequest('/audit'),
        activeSession.user.role === 'viewer' ? Promise.resolve({ conversations: [] }) : adminRequest('/conversations'),
        ['admin', 'operator'].includes(activeSession.user.role)
          ? adminRequest('/settings')
          : Promise.resolve({ settings: null }),
      ])
      setOverview(dashboard)
      setUsers(userData.users)
      setAudit(auditData?.entries || dashboard.recentAudit)
      setConversations(conversationData.conversations)
      setAdminSettings(settingsData.settings)
      if (settingsData.settings) {
        setAlertsEnabledDraft(settingsData.settings.alertsEnabled)
        setFreshnessHoursDraft(String(settingsData.settings.freshnessThresholdHours))
        setQuickRepliesDraft(settingsData.settings.supportQuickReplies.join('\n'))
      }
      setSelectedConversationId((current) => (
        conversationData.conversations.some((item) => item.id === current)
          ? current
          : conversationData.conversations[0]?.id || ''
      ))
    } catch (error) {
      if (error.status === 401) {
        setSession(null)
        setCsrfToken('')
        setErrorMessage(t.adminSessionExpired)
      } else {
        setErrorMessage(error.message || t.adminLoadError)
      }
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    let cancelled = false
    async function restoreSession() {
      try {
        const status = await adminRequest('/status')
        if (cancelled) return
        setConfigured(status.configured)
        if (!status.configured) {
          setLoading(false)
          return
        }
        try {
          const restored = await adminRequest('/session')
          if (cancelled) return
          const activeSession = { user: restored.user }
          setSession(activeSession)
          setCsrfToken(restored.csrfToken)
          await loadDashboard(activeSession)
        } catch (error) {
          if (cancelled) return
          if (error.status !== 401) setErrorMessage(error.message || t.adminLoadError)
          setLoading(false)
        }
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(error.message || t.adminLoadError)
          setLoading(false)
        }
      }
    }
    restoreSession()
    return () => {
      cancelled = true
    }
  }, [loadDashboard, statusRetry, t])

  useEffect(() => {
    if (!session || session.user.role === 'viewer') return undefined

    let cancelled = false
    async function refreshSupportInbox() {
      try {
        const result = await adminRequest('/conversations')
        if (cancelled) return
        setConversations(result.conversations)
        if (!selectedConversationId) {
          setSelectedConversationId(result.conversations[0]?.id || '')
          return
        }
        if (!result.conversations.some((item) => item.id === selectedConversationId)) {
          setSelectedConversationId(result.conversations[0]?.id || '')
          setSelectedConversation(null)
          return
        }
        const detail = await adminRequest(`/conversations/${encodeURIComponent(selectedConversationId)}`)
        if (!cancelled) setSelectedConversation(detail.conversation)
      } catch (error) {
        if (!cancelled) {
          if (error.status === 401) setSession(null)
          setSupportError(error.message || t.adminApiError)
        }
      }
    }

    refreshSupportInbox()
    const intervalId = window.setInterval(refreshSupportInbox, 4000)
    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [session, selectedConversationId, t.adminApiError])

  async function signIn(event) {
    event.preventDefault()
    setWorking(true)
    setErrorMessage('')
    setFeedback('')
    try {
      const result = await adminRequest('/login', {
        method: 'POST',
        body: { username, password },
      })
      const activeSession = { user: result.user }
      setSession(activeSession)
      setCsrfToken(result.csrfToken)
      setPassword('')
      await loadDashboard(activeSession)
    } catch (error) {
      setErrorMessage(error.status === 401 || error.status === 429 ? t.adminLoginError : error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function signOut() {
    setWorking(true)
    setErrorMessage('')
    try {
      await adminRequest('/logout', { method: 'POST', csrfToken })
      setSession(null)
      setCsrfToken('')
      setOverview(null)
      setUsers([])
      setAudit([])
      setConversations([])
      setSelectedConversationId('')
      setSelectedConversation(null)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function sendSupportReply(event) {
    event.preventDefault()
    if (!selectedConversation || !supportReply.trim()) return
    setWorking(true)
    setSupportError('')
    try {
      await adminRequest(`/conversations/${encodeURIComponent(selectedConversation.id)}/messages`, {
        method: 'POST',
        csrfToken,
        body: { text: supportReply },
      })
      setSupportReply('')
      const detail = await adminRequest(`/conversations/${encodeURIComponent(selectedConversation.id)}`)
      setSelectedConversation(detail.conversation)
      const inbox = await adminRequest('/conversations')
      setConversations(inbox.conversations)
    } catch (error) {
      setSupportError(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function setSupportConversationStatus(status) {
    if (!selectedConversation) return
    setWorking(true)
    setSupportError('')
    try {
      const result = await adminRequest(`/conversations/${encodeURIComponent(selectedConversation.id)}`, {
        method: 'PATCH',
        csrfToken,
        body: { status },
      })
      setSelectedConversation(result.conversation)
      const inbox = await adminRequest('/conversations')
      setConversations(inbox.conversations)
    } catch (error) {
      setSupportError(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function saveAdminSettings(event) {
    event.preventDefault()
    const supportQuickReplies = quickRepliesDraft
      .split('\n')
      .map((reply) => reply.trim())
      .filter(Boolean)
    setWorking(true)
    setErrorMessage('')
    setFeedback('')
    try {
      const result = await adminRequest('/settings', {
        method: 'PATCH',
        csrfToken,
        body: {
          alertsEnabled: alertsEnabledDraft,
          freshnessThresholdHours: Number(freshnessHoursDraft),
          supportQuickReplies,
        },
      })
      setAdminSettings(result.settings)
      setQuickRepliesDraft(result.settings.supportQuickReplies.join('\n'))
      setFeedback(t.adminSettingsSaved)
      await loadDashboard(session)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function saveShipmentTrackingInfo(event) {
    event.preventDefault()
    if (!mapShipment) return
    setWorking(true)
    setErrorMessage('')
    setFeedback('')
    try {
      const result = await adminRequest(
        `/shipments/${encodeURIComponent(mapShipment.trackingNumber)}/tracking-info`,
        {
          method: 'PATCH',
          csrfToken,
          body: {
            sourceLabel: trackingSourceDraft,
            estimatedDelivery: estimatedDeliveryDraft || null,
          },
        },
      )
      setOverview((current) => ({
        ...current,
        shipments: current.shipments.map((shipment) => (
          shipment.trackingNumber === mapShipment.trackingNumber
            ? { ...shipment, trackingMetadata: result.trackingMetadata }
            : shipment
        )),
      }))
      setFeedback(t.adminTrackingInfoSaved)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function saveShipmentStatus(shipment, status) {
    setWorking(true)
    setErrorMessage('')
    setFeedback('')
    try {
      const result = await adminRequest(`/shipments/${encodeURIComponent(shipment.trackingNumber)}`, {
        method: 'PATCH',
        csrfToken,
        body: { status },
      })
      setOverview((current) => {
        const shipments = current.shipments.map((item) =>
          item.trackingNumber === shipment.trackingNumber ? result.shipment : item,
        )
        return {
          ...current,
          shipments,
          metrics: {
            ...current.metrics,
            delivered: shipments.filter((item) => item.currentStatus === 'DELIVERED').length,
            attention: shipments.filter((item) => ['EXCEPTION', 'RETURNED'].includes(item.currentStatus)).length,
          },
        }
      })
      const updatedAudit = await adminRequest('/audit')
      setAudit(updatedAudit.entries)
      setFeedback(t.adminStatusSaved)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function chooseParcelLocation(shipment) {
    setMapShipmentNumber(shipment.trackingNumber)
    setTrackingSourceDraft(shipment.trackingMetadata?.sourceLabel || '')
    setEstimatedDeliveryDraft(shipment.trackingMetadata?.estimatedDelivery || '')
    setMapPositionDraft(
      shipment.currentPosition || resolveGlobeLocation(getLatestTrackingEvent(shipment.events)?.location),
    )
    setShipmentAttachments([])
    setAttachmentFile(null)
    attachmentRequestRef.current = shipment.trackingNumber
    try {
      const result = await adminRequest(`/shipments/${encodeURIComponent(shipment.trackingNumber)}/attachments`)
      if (attachmentRequestRef.current === shipment.trackingNumber) setShipmentAttachments(result.attachments)
    } catch (error) {
      if (attachmentRequestRef.current === shipment.trackingNumber) {
        setErrorMessage(error.message || t.adminApiError)
      }
    }
  }

  async function uploadShipmentAttachment(event) {
    event.preventDefault()
    if (!mapShipment || !attachmentFile) return
    const formElement = event.currentTarget
    setWorking(true)
    setErrorMessage('')
    setFeedback('')
    try {
      let result
      if (supabase) {
        const uploadRequest = await adminRequest(
          `/shipments/${encodeURIComponent(mapShipment.trackingNumber)}/attachments/upload-url`,
          {
            method: 'POST',
            csrfToken,
            body: {
              fileName: attachmentFile.name,
              mediaType: attachmentFile.type,
              size: attachmentFile.size,
            },
          },
        )
        const { upload } = uploadRequest
        const { error: uploadError } = await supabase.storage
          .from('atlas-private')
          .uploadToSignedUrl(upload.storedName, upload.token, attachmentFile, {
            contentType: upload.mediaType,
            upsert: false,
          })
        if (uploadError) throw uploadError
        try {
          result = await adminRequest(
            `/shipments/${encodeURIComponent(mapShipment.trackingNumber)}/attachments/complete`,
            {
              method: 'POST',
              csrfToken,
              body: {
                id: upload.id,
                storedName: upload.storedName,
                fileName: upload.fileName,
                mediaType: upload.mediaType,
                size: upload.size,
              },
            },
          )
        } catch (completionError) {
          const { error: cleanupError } = await supabase.storage
            .from('atlas-private')
            .remove([upload.storedName])
          if (cleanupError) {
            throw new AggregateError(
              [completionError, cleanupError],
              `${completionError.message} Le fichier temporaire n’a pas pu être supprimé.`,
            )
          }
          throw completionError
        }
      } else {
        const formData = new FormData()
        formData.append('file', attachmentFile)
        result = await adminRequest(`/shipments/${encodeURIComponent(mapShipment.trackingNumber)}/attachments`, {
          method: 'POST',
          csrfToken,
          body: formData,
        })
      }
      setShipmentAttachments((current) => [result.attachment, ...current])
      setAttachmentFile(null)
      formElement.reset()
      setFeedback(t.adminAttachmentAdded)
      const updatedAudit = await adminRequest('/audit')
      setAudit(updatedAudit.entries)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function updateAttachmentVisibility(attachment) {
    setWorking(true)
    setErrorMessage('')
    try {
      const result = await adminRequest(`/attachments/${encodeURIComponent(attachment.id)}`, {
        method: 'PATCH',
        csrfToken,
        body: { isPublic: !attachment.isPublic },
      })
      setShipmentAttachments((current) => current.map((item) => item.id === attachment.id ? result.attachment : item))
      setFeedback(result.attachment.isPublic ? t.adminAttachmentPublished : t.adminAttachmentPrivateFeedback)
      const updatedAudit = await adminRequest('/audit')
      setAudit(updatedAudit.entries)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function removeShipmentAttachment(attachment) {
    if (!window.confirm(t.adminAttachmentDeleteConfirm)) return
    setWorking(true)
    setErrorMessage('')
    try {
      await adminRequest(`/attachments/${encodeURIComponent(attachment.id)}`, {
        method: 'DELETE',
        csrfToken,
      })
      setShipmentAttachments((current) => current.filter((item) => item.id !== attachment.id))
      setFeedback(t.adminAttachmentRemoved)
      const updatedAudit = await adminRequest('/audit')
      setAudit(updatedAudit.entries)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function saveParcelLocation() {
    if (!mapShipment || !mapPositionDraft) return
    setWorking(true)
    setErrorMessage('')
    setFeedback('')
    try {
      const result = await adminRequest(`/shipments/${encodeURIComponent(mapShipment.trackingNumber)}/location`, {
        method: 'PATCH',
        csrfToken,
        body: mapPositionDraft,
      })
      setOverview((current) => ({
        ...current,
        shipments: current.shipments.map((shipment) => shipment.trackingNumber === mapShipment.trackingNumber
          ? { ...shipment, currentPosition: result.position }
          : shipment),
      }))
      setMapPositionDraft(result.position)
      const updatedAudit = await adminRequest('/audit')
      setAudit(updatedAudit.entries)
      setFeedback(t.adminPositionSaved)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function createUser(event) {
    event.preventDefault()
    setWorking(true)
    setErrorMessage('')
    setFeedback('')
    try {
      await adminRequest('/users', { method: 'POST', csrfToken, body: newUser })
      setNewUser({ username: '', password: '', role: 'operator' })
      const updated = await adminRequest('/users')
      setUsers(updated.users)
      setFeedback(t.adminFeedbackCreated)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function updateCarrierAvailability(carrier) {
    setWorking(true)
    setErrorMessage('')
    setFeedback('')
    try {
      const result = await adminRequest(`/carriers/${encodeURIComponent(carrier.code)}`, {
        method: 'PATCH',
        csrfToken,
        body: { enabled: !carrier.enabled },
      })
      setOverview((current) => ({
        ...current,
        carriers: current.carriers.map((item) => item.code === carrier.code ? result.carrier : item),
        metrics: {
          ...current.metrics,
          carriers: current.carriers.filter((item) => item.code !== carrier.code && item.enabled).length + Number(result.carrier.enabled),
        },
      }))
      const updatedAudit = await adminRequest('/audit')
      setAudit(updatedAudit.entries)
      setFeedback(result.carrier.enabled ? t.adminCarrierEnabled : t.adminCarrierDisabled)
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
    } finally {
      setWorking(false)
    }
  }

  async function updateUser(user, changes) {
    setWorking(true)
    setErrorMessage('')
    setFeedback('')
    try {
      const result = await adminRequest(`/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        csrfToken,
        body: changes,
      })
      setUsers((current) => current.map((item) => item.id === result.user.id ? result.user : item))
      if (user.id === session.user.id) {
        setSession({ user: result.user })
        setOverview((current) => current ? { ...current, userRole: result.user.role } : current)
      }
      setFeedback(t.adminFeedbackUpdated)
      return true
    } catch (error) {
      setErrorMessage(error.message || t.adminApiError)
      return false
    } finally {
      setWorking(false)
    }
  }

  const waitingConversationCount = conversations.filter(
    (conversation) => conversation.status === 'open' && conversation.lastMessage?.sender === 'customer',
  ).length
  const visibleConversations = conversations.filter((conversation) => {
    if (supportFilter === 'unread') return conversation.unread
    if (supportFilter === 'waiting') {
      return conversation.status === 'open' && conversation.lastMessage?.sender === 'customer'
    }
    return true
  })

  return (
    <div className="admin-page">
      <SiteHeader />
      <main className="admin-main">
        <div className="admin-heading">
          <div>
            <p className="eyebrow">{t.adminEyebrow}</p>
            <h1>{t.adminTitle}</h1>
            <p className="admin-lede">{t.adminDescription}</p>
          </div>
          <Link className="admin-back-link" to="/">{t.navTrack}</Link>
        </div>

        {errorMessage && <p className="admin-feedback admin-feedback-error" role="alert">{errorMessage}</p>}
        {feedback && <p className="admin-feedback" role="status">{feedback}</p>}

        {configured === null ? (
          loading ? (
            <p className="admin-loading" role="status">{t.adminLoading}</p>
          ) : (
            <section className="admin-panel admin-setup-panel">
              <span className="admin-panel-index">01</span>
              <div>
                <h2>{t.adminLoadError}</h2>
                <button className="admin-text-button" type="button" onClick={() => {
                  setErrorMessage('')
                  setLoading(true)
                  setStatusRetry((current) => current + 1)
                }}>{t.adminRetry}</button>
              </div>
            </section>
          )
        ) : configured === false ? (
          <section className="admin-panel admin-setup-panel">
            <span className="admin-panel-index">01</span>
            <div>
              <h2>{t.adminUnconfigured}</h2>
              <p>{t.adminSetupHint}</p>
            </div>
          </section>
        ) : !session ? (
          <section className="admin-panel admin-login-panel">
            <div className="admin-login-intro">
              <p className="section-kicker">ATLAS · ADMIN</p>
              <h2>{t.adminSignIn}</h2>
              <p>{t.adminSessionReady}</p>
            </div>
            <form className="admin-login-form" onSubmit={signIn}>
              <label>
                <span>{t.adminUsername}</span>
                <input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required />
              </label>
              <label>
                <span>{t.adminPassword}</span>
                <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
              </label>
              <button className="admin-primary-button" type="submit" disabled={working || loading}>
                {working ? t.adminSigningIn : t.adminSignInAction}
              </button>
            </form>
          </section>
        ) : (
          <>
            <div className="admin-session-bar">
              <div>
                <span className="admin-session-dot" />
                <strong>{session.user.username}</strong>
                <span>{roleLabel(session.user.role, t)}</span>
              </div>
              <button type="button" className="admin-text-button" onClick={signOut} disabled={working}>{t.adminSignOut}</button>
            </div>
            {loading ? (
              <p className="admin-loading" role="status">{t.adminLoading}</p>
            ) : overview ? (
              <>
                <section className="admin-metrics" aria-label={t.adminOverview}>
                  {[
                    [t.adminTotalShipments, overview.metrics.shipments],
                    [t.adminDelivered, overview.metrics.delivered],
                    [t.adminAttention, overview.metrics.attention],
                    [t.adminActiveCarriers, overview.metrics.carriers],
                    [t.adminActiveUsers, overview.metrics.users],
                  ].map(([label, value]) => (
                    <article className="admin-metric-card" key={label}>
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </article>
                  ))}
                </section>

                {session.user.role !== 'viewer' && (
                  <section className="admin-panel admin-support-panel">
                    <div className="admin-section-heading">
                      <div>
                        <p className="section-kicker">01 · {t.adminSupportTitle}</p>
                        <h2>{t.adminSupportTitle}</h2>
                        <p className="admin-panel-note">{t.adminSupportDescription}</p>
                      </div>
                      <span className="admin-demo-chip">{waitingConversationCount} {t.adminSupportWaitingCount}</span>
                    </div>
                    {supportError && <p className="admin-feedback admin-feedback-error" role="alert">{supportError}</p>}
                    <div className="admin-support-layout">
                      <div className="admin-support-list" aria-label={t.adminSupportTitle}>
                        <div className="admin-support-filters">
                          {[
                            ['all', t.adminSupportFilterAll, conversations.length],
                            ['unread', t.adminSupportFilterUnread, conversations.filter((item) => item.unread).length],
                            ['waiting', t.adminSupportFilterWaiting, waitingConversationCount],
                          ].map(([value, label, count]) => (
                            <button
                              className={supportFilter === value ? 'admin-support-filter admin-support-filter-active' : 'admin-support-filter'}
                              type="button"
                              key={value}
                              aria-pressed={supportFilter === value}
                              onClick={() => setSupportFilter(value)}
                            >
                              {label} <span>{count}</span>
                            </button>
                          ))}
                        </div>
                        {visibleConversations.map((item) => (
                          <button
                            type="button"
                            className={`admin-support-item ${item.id === selectedConversationId ? 'admin-support-item-selected' : ''}`}
                            key={item.id}
                            aria-pressed={item.id === selectedConversationId}
                            onClick={() => {
                              setSelectedConversationId(item.id)
                              setSupportError('')
                            }}
                          >
                            <span className="admin-support-item-heading">
                              <strong>{item.trackingNumber}</strong>
                              {item.unread && <span className="admin-support-unread">{t.adminSupportUnread}</span>}
                            </span>
                            <span className="admin-support-preview">{item.lastMessage?.text || t.supportChatNoMessages}</span>
                            <span className="admin-support-item-meta">
                              <span>{item.status === 'open' ? t.supportChatStatusOpen : t.supportChatStatusClosed}</span>
                              <span>{item.messageCount} {t.adminSupportMessages}</span>
                            </span>
                          </button>
                        ))}
                        {!conversations.length && <p className="admin-empty">{t.adminSupportEmpty}</p>}
                      </div>
                      <div className="admin-support-thread">
                        {selectedConversation ? (
                          <>
                            <div className="admin-support-thread-heading">
                              <div>
                                <Link to={`/track/${encodeURIComponent(selectedConversation.trackingNumber)}`}>
                                  {selectedConversation.trackingNumber}
                                </Link>
                                <span>{selectedConversation.status === 'open' ? t.supportChatStatusOpen : t.supportChatStatusClosed}</span>
                              </div>
                              <button
                                type="button"
                                className="admin-text-button"
                                disabled={working}
                                onClick={() => setSupportConversationStatus(selectedConversation.status === 'open' ? 'closed' : 'open')}
                              >
                                {selectedConversation.status === 'open' ? t.adminSupportClose : t.adminSupportReopen}
                              </button>
                            </div>
                            <div className="admin-support-messages">
                              {selectedConversation.messages.map((message) => (
                                <article
                                  className={`admin-support-message ${message.sender === 'admin' ? 'admin-support-message-agent' : ''}`}
                                  key={message.id}
                                >
                                  <div>
                                    <strong>{message.sender === 'admin' ? message.senderName : t.adminSupportCustomer}</strong>
                                    <time dateTime={message.createdAt}>
                                      {new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : 'en-GB', {
                                        dateStyle: 'medium',
                                        timeStyle: 'short',
                                      }).format(new Date(message.createdAt))}
                                    </time>
                                  </div>
                                  <p>{message.text}</p>
                                </article>
                              ))}
                              {!selectedConversation.messages.length && <p className="admin-empty">{t.supportChatNoMessages}</p>}
                            </div>
                            {selectedConversation.status === 'open' && (
                              <form className="admin-support-compose" onSubmit={sendSupportReply}>
                                <label htmlFor="admin-support-reply">{t.adminSupportReply}</label>
                                {adminSettings?.supportQuickReplies.length > 0 && (
                                  <div className="admin-support-quick-replies" aria-label={t.adminSupportQuickReplies}>
                                    {adminSettings.supportQuickReplies.map((reply) => (
                                      <button
                                        type="button"
                                        key={reply}
                                        onClick={() => setSupportReply(reply)}
                                      >
                                        {reply}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                <textarea
                                  id="admin-support-reply"
                                  value={supportReply}
                                  maxLength={2000}
                                  rows={3}
                                  placeholder={t.adminSupportPlaceholder}
                                  onChange={(event) => setSupportReply(event.target.value)}
                                  required
                                />
                                <div>
                                  <span>{supportReply.length}/2000</span>
                                  <button className="admin-primary-button" type="submit" disabled={working || !supportReply.trim()}>
                                    {t.adminSupportSend}
                                  </button>
                                </div>
                              </form>
                            )}
                          </>
                        ) : (
                          <p className="admin-empty">{t.adminSupportSelect}</p>
                        )}
                      </div>
                    </div>
                  </section>
                )}

                {session.user.role === 'admin' && adminSettings && (
                  <section className="admin-panel admin-settings-panel">
                    <div className="admin-section-heading">
                      <div>
                        <p className="section-kicker">01 · {t.adminOverview}</p>
                        <h2>{t.adminSettingsTitle}</h2>
                        <p className="admin-panel-note">{t.adminSettingsDescription}</p>
                      </div>
                    </div>
                    <form className="admin-settings-form" onSubmit={saveAdminSettings}>
                      <label className="admin-settings-toggle">
                        <input
                          type="checkbox"
                          checked={alertsEnabledDraft}
                          onChange={(event) => setAlertsEnabledDraft(event.target.checked)}
                        />
                        <span>{t.adminAlertsEnabled}</span>
                      </label>
                      <label>
                        <span>{t.adminFreshnessHours}</span>
                        <input
                          type="number"
                          min="1"
                          max="720"
                          value={freshnessHoursDraft}
                          onChange={(event) => setFreshnessHoursDraft(event.target.value)}
                          required
                        />
                      </label>
                      <label>
                        <span>{t.adminQuickRepliesLabel}</span>
                        <textarea
                          value={quickRepliesDraft}
                          onChange={(event) => setQuickRepliesDraft(event.target.value)}
                          maxLength={1615}
                          rows={4}
                        />
                        <small>{t.adminQuickRepliesLimit}</small>
                      </label>
                      <button className="admin-primary-button" type="submit" disabled={working}>
                        {t.adminSaveSettings}
                      </button>
                    </form>
                  </section>
                )}

                <section className="admin-panel admin-shipments-panel">
                  <div className="admin-section-heading">
                    <div><p className="section-kicker">01 · {t.adminOverview}</p><h2>{t.adminShipments}</h2></div>
                    <span className="admin-demo-chip">{t.adminDemoOnly}</span>
                  </div>
                  <p className="admin-panel-note">{t.adminDemoNotice}</p>
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead><tr><th>{t.adminTrackingNumber}</th><th>{t.adminRoute}</th><th>{t.adminCurrentStatus}</th></tr></thead>
                      <tbody>
                        {overview.shipments.map((shipment) => (
                          <tr key={shipment.trackingNumber}>
                            <td data-label={t.adminTrackingNumber}><Link to={`/track/${encodeURIComponent(shipment.trackingNumber)}`}>{shipment.trackingNumber}</Link></td>
                            <td data-label={t.adminRoute}>
                              {getPlace(shipment.origin)} <span aria-hidden="true">→</span> {getPlace(shipment.destination)}
                              <small> · {t.transportModes[shipment.transportMode] || t.transportModes.other}</small>
                            </td>
                            <td data-label={t.adminCurrentStatus}>
                              <div className="admin-shipment-actions">
                                <select
                                  aria-label={`${t.adminCurrentStatus}: ${shipment.trackingNumber}`}
                                  value={shipment.currentStatus}
                                  disabled={working || session.user.role === 'viewer'}
                                  onChange={(event) => saveShipmentStatus(shipment, event.target.value)}
                                >
                                  {SHIPMENT_STATUSES.map((status) => <option value={status} key={status}>{t.status[status] || status}</option>)}
                                </select>
                                {session.user.role === 'admin' && (
                                  <button className="admin-text-button" type="button" disabled={working} onClick={() => chooseParcelLocation(shipment)}>
                                    {t.adminMapAndFiles}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!overview.shipments.length && <p className="admin-empty">{t.adminNoShipments}</p>}
                  </div>
                  {mapShipment && session.user.role === 'admin' && (
                    <div className="admin-location-editor">
                      <div>
                        <p className="section-kicker">{mapShipment.trackingNumber}</p>
                        <h3>{t.adminPinLocation}</h3>
                      </div>
                      <TrackingGlobe
                        key={mapShipment.trackingNumber}
                        className="admin-shipment-globe"
                        origin={mapShipment.origin}
                        destination={mapShipment.destination}
                        currentPosition={mapPosition}
                        showControls
                        editable
                        onPositionChange={setMapPositionDraft}
                      />
                      <div className="admin-location-editor-footer">
                        <span>
                          {mapPositionDraft
                            ? `${mapPositionDraft.latitude.toFixed(5)}, ${mapPositionDraft.longitude.toFixed(5)}`
                            : t.globePositionUnavailable}
                        </span>
                        <button className="admin-primary-button" type="button" disabled={working || !mapPositionDraft} onClick={saveParcelLocation}>
                          {t.adminSavePosition}
                        </button>
                      </div>
                      <form className="admin-tracking-info-form" onSubmit={saveShipmentTrackingInfo}>
                        <h3>{t.adminTrackingSource}</h3>
                        <label>
                          <span>{t.adminShipmentSource}</span>
                          <input
                            type="text"
                            value={trackingSourceDraft}
                            maxLength={120}
                            placeholder={t.adminShipmentSourcePlaceholder}
                            onChange={(event) => setTrackingSourceDraft(event.target.value)}
                          />
                        </label>
                        <label>
                          <span>{t.adminEstimatedDelivery}</span>
                          <input
                            type="date"
                            value={estimatedDeliveryDraft}
                            onChange={(event) => setEstimatedDeliveryDraft(event.target.value)}
                          />
                          <small>{t.adminEstimateNote}</small>
                        </label>
                        <button className="admin-primary-button" type="submit" disabled={working}>
                          {t.adminSaveTrackingInfo}
                        </button>
                      </form>
                      <div className="admin-attachment-manager">
                        <div className="admin-attachment-heading">
                          <h3>{t.adminAttachments}</h3>
                          <span>{t.adminAttachmentPrivacy}</span>
                        </div>
                        <form className="admin-attachment-upload" onSubmit={uploadShipmentAttachment}>
                          <label>
                            <span>{t.adminChooseFile}</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,application/pdf"
                              required
                              disabled={working}
                              onChange={(event) => setAttachmentFile(event.target.files?.[0] || null)}
                            />
                          </label>
                          <button className="admin-primary-button" type="submit" disabled={working || !attachmentFile}>
                            {t.adminUploadFile}
                          </button>
                        </form>
                        <ul className="admin-attachment-list">
                          {shipmentAttachments.map((attachment) => (
                            <li key={attachment.id}>
                              {attachment.mediaType.startsWith('image/') && (
                                <img src={`${API_BASE}${attachment.downloadUrl}`} alt="" loading="lazy" crossOrigin="use-credentials" />
                              )}
                              <div>
                                <strong>{attachment.fileName}</strong>
                                <span>
                                  {Math.max(1, Math.round(attachment.size / 1024))} KB · {attachment.isPublic ? t.adminAttachmentPublic : t.adminAttachmentPrivate}
                                </span>
                              </div>
                              <a href={`${API_BASE}${attachment.downloadUrl}`} target="_blank" rel="noreferrer">{t.adminOpenFile}</a>
                              <button type="button" className="admin-text-button" disabled={working} onClick={() => updateAttachmentVisibility(attachment)}>
                                {attachment.isPublic ? t.adminHideFile : t.adminPublishFile}
                              </button>
                              <button type="button" className="admin-text-button" disabled={working} onClick={() => removeShipmentAttachment(attachment)}>
                                {t.adminRemoveAttachment}
                              </button>
                            </li>
                          ))}
                          {!shipmentAttachments.length && <li className="admin-attachment-empty">{t.adminNoAttachments}</li>}
                        </ul>
                      </div>
                    </div>
                  )}
                </section>

                <section className="admin-panel admin-carriers-panel">
                  <div className="admin-section-heading">
                    <div><p className="section-kicker">02 · {t.adminOverview}</p><h2>{t.adminCarriers}</h2></div>
                  </div>
                  <div className="admin-carrier-list">
                    {overview.carriers.map((carrier) => (
                      <article className="admin-carrier-card" key={carrier.code}>
                        <span className="admin-carrier-mark">
                          <CarrierMark code={carrier.code} name={carrier.name} />
                        </span>
                        <div><strong>{carrier.name}</strong><span>{carrier.enabled ? t.adminCarrierEnabled : t.adminCarrierDisabled}</span></div>
                        <span className="admin-demo-chip">{carrier.mode === 'demo' ? t.adminDemoOnly : t.adminEnabled}</span>
                        {session.user.role === 'admin' && (
                          <button
                            className="admin-text-button"
                            type="button"
                            disabled={working}
                            onClick={() => updateCarrierAvailability(carrier)}
                          >
                            {carrier.enabled ? t.adminDisableCarrier : t.adminEnableCarrier}
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                  <p className="admin-panel-note">{t.adminNoLiveCarrier}</p>
                </section>

                {session.user.role === 'admin' && (
                  <section className="admin-panel admin-users-panel">
                    <div className="admin-section-heading">
                      <div><p className="section-kicker">03 · {t.adminOverview}</p><h2>{t.adminUsers}</h2></div>
                    </div>
                    <form className="admin-create-user" onSubmit={createUser}>
                      <h3>{t.adminCreateUser}</h3>
                      <label><span>{t.adminUsername}</span><input value={newUser.username} onChange={(event) => setNewUser({ ...newUser, username: event.target.value })} minLength="3" maxLength="48" required /></label>
                      <label><span>{t.adminNewPassword}</span><input type="password" value={newUser.password} onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} minLength="12" maxLength="256" required /></label>
                      <label><span>{t.adminRole}</span><select value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value })}><option value="admin">{t.adminRoleAdmin}</option><option value="operator">{t.adminRoleOperator}</option><option value="viewer">{t.adminRoleViewer}</option></select></label>
                      <button className="admin-primary-button" type="submit" disabled={working}>{t.adminCreateUserAction}</button>
                    </form>
                    <div className="admin-user-list">
                      {users.map((user) => (
                        <article className="admin-user-row" key={user.id}>
                          <div className="admin-user-identity"><strong>{user.username}</strong><span>{user.disabled ? t.adminDisabled : t.adminEnabled}</span></div>
                          <label className="admin-user-role"><span>{t.adminRole}</span><select value={user.role} disabled={working} onChange={(event) => updateUser(user, { role: event.target.value })}><option value="admin">{t.adminRoleAdmin}</option><option value="operator">{t.adminRoleOperator}</option><option value="viewer">{t.adminRoleViewer}</option></select></label>
                          <button className="admin-text-button" type="button" disabled={working} onClick={() => updateUser(user, { disabled: !user.disabled })}>{user.disabled ? t.adminEnable : t.adminDisable}</button>
                          <form
                            className="admin-reset-form"
                            onSubmit={async (event) => {
                              event.preventDefault()
                              const updated = await updateUser(user, { password: passwordResets[user.id] })
                              if (updated) setPasswordResets((current) => ({ ...current, [user.id]: '' }))
                            }}
                          >
                            <input
                              aria-label={`${t.adminResetPassword}: ${user.username}`}
                              type="password"
                              autoComplete="new-password"
                              minLength="12"
                              maxLength="256"
                              placeholder={t.adminResetPassword}
                              value={passwordResets[user.id] || ''}
                              onChange={(event) => setPasswordResets((current) => ({ ...current, [user.id]: event.target.value }))}
                              required
                            />
                            <button className="admin-text-button" type="submit" disabled={working}>{t.adminResetAction}</button>
                          </form>
                        </article>
                      ))}
                      {!users.length && <p className="admin-empty">{t.adminNoUsers}</p>}
                    </div>
                  </section>
                )}

                <section className="admin-panel admin-audit-panel">
                  <div className="admin-section-heading">
                    <div><p className="section-kicker">04 · {t.adminOverview}</p><h2>{t.adminAudit}</h2></div>
                  </div>
                  {audit.length ? (
                    <div className="admin-audit-list">
                      {audit.map((entry) => (
                        <article className="admin-audit-row" key={entry.id}>
                          <time dateTime={entry.createdAt}>{new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(entry.createdAt))}</time>
                          <strong>{entry.action}</strong>
                          <span>{entry.target || '—'}</span>
                          <span>{entry.details || '—'}</span>
                        </article>
                      ))}
                    </div>
                  ) : <p className="admin-empty">{t.adminNoAudit}</p>}
                </section>
              </>
            ) : <p className="admin-loading">{t.adminLoadError}</p>}
          </>
        )}
      </main>
    </div>
  )
}

function roleLabel(role, t) {
  return {
    admin: t.adminRoleAdmin,
    operator: t.adminRoleOperator,
    viewer: t.adminRoleViewer,
  }[role] || role
}
