import { useEffect, useRef, useState } from 'react'
import { useLocale } from '../localeContext.js'
import './SupportChat.css'

const API_BASE = import.meta.env.VITE_API_URL || ''

function readStoredConversation(trackingNumber) {
  try {
    const stored = JSON.parse(sessionStorage.getItem(`atlas-support:${trackingNumber}`) || 'null')
    return {
      conversation: typeof stored?.id === 'string' && typeof stored?.token === 'string' ? stored : null,
      warning: false,
    }
  } catch {
    return { conversation: null, warning: true }
  }
}

async function supportRequest(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${API_BASE}/api/support${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.message || 'Support chat request failed.')
    error.status = response.status
    throw error
  }
  return data
}

export default function SupportChat({ trackingNumber }) {
  const { t, language } = useLocale()
  const [storedConversation] = useState(() => readStoredConversation(trackingNumber))
  const [active, setActive] = useState(storedConversation.conversation)
  const [conversation, setConversation] = useState(null)
  const [draft, setDraft] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [storageWarning, setStorageWarning] = useState(storedConversation.warning)
  const transcriptRef = useRef(null)

  useEffect(() => {
    if (!active) return undefined

    let cancelled = false
    const loadConversation = async () => {
      try {
        const result = await supportRequest(`/conversations/${encodeURIComponent(active.id)}`, { token: active.token })
        if (!cancelled) {
          setConversation(result.conversation)
          setError('')
        }
      } catch (requestError) {
        if (!cancelled) setError(requestError.message || t.supportChatError)
      }
    }

    loadConversation()
    const intervalId = window.setInterval(loadConversation, 5000)
    return () => {
      cancelled = true
      window.clearInterval(intervalId)
    }
  }, [active, t.supportChatError])

  useEffect(() => {
    const transcript = transcriptRef.current
    if (transcript) transcript.scrollTop = transcript.scrollHeight
  }, [conversation?.messages.length])

  async function startConversation() {
    setWorking(true)
    setError('')
    try {
      const result = await supportRequest('/conversations', {
        method: 'POST',
        body: { trackingNumber },
      })
      const session = { id: result.conversation.id, token: result.token }
      setActive(session)
      try {
        sessionStorage.setItem(`atlas-support:${trackingNumber}`, JSON.stringify(session))
        setStorageWarning(false)
      } catch {
        setStorageWarning(true)
      }
    } catch (requestError) {
      setError(requestError.message || t.supportChatError)
    } finally {
      setWorking(false)
    }
  }

  async function sendMessage(event) {
    event.preventDefault()
    if (!active || !draft.trim()) return
    setWorking(true)
    setError('')
    try {
      await supportRequest(`/conversations/${encodeURIComponent(active.id)}/messages`, {
        method: 'POST',
        token: active.token,
        body: { text: draft },
      })
      setDraft('')
      const result = await supportRequest(`/conversations/${encodeURIComponent(active.id)}`, { token: active.token })
      setConversation(result.conversation)
    } catch (requestError) {
      setError(requestError.message || t.supportChatError)
    } finally {
      setWorking(false)
    }
  }

  function startNewConversation() {
    try {
      sessionStorage.removeItem(`atlas-support:${trackingNumber}`)
    } catch {
      setStorageWarning(true)
    }
    setActive(null)
    setConversation(null)
    setDraft('')
    setError('')
  }

  return (
    <section className="support-chat" aria-labelledby="support-chat-title">
      <header className="support-chat-heading">
        <div>
          <p className="section-kicker">{t.supportChatEyebrow}</p>
          <h2 id="support-chat-title">{t.supportChatTitle}</h2>
        </div>
        <button
          className="support-chat-toggle"
          type="button"
          aria-expanded={expanded}
          aria-controls="support-chat-panel"
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? t.supportChatHide : t.supportChatOpen}
        </button>
      </header>
      {expanded && (
        <div className="support-chat-panel" id="support-chat-panel">
          <p className="support-chat-intro">{t.supportChatIntro}</p>
          {active && conversation ? (
            <>
              <div className="support-chat-status-row">
                <span>{t.supportChatReference}: {trackingNumber}</span>
                <span className={`support-chat-status support-chat-status-${conversation.status}`}>
                  {conversation.status === 'open' ? t.supportChatStatusOpen : t.supportChatStatusClosed}
                </span>
              </div>
              <div className="support-chat-messages" ref={transcriptRef} aria-live="polite">
                {conversation.messages.length ? conversation.messages.map((message) => (
                  <article
                    className={`support-chat-message ${message.sender === 'admin' ? 'support-chat-message-agent' : ''}`}
                    key={message.id}
                  >
                    <div>
                      <strong>{message.sender === 'admin' ? message.senderName : t.supportChatYou}</strong>
                      <time dateTime={message.createdAt}>
                        {new Intl.DateTimeFormat(language === 'fr' ? 'fr-FR' : 'en-GB', {
                          hour: '2-digit',
                          minute: '2-digit',
                        }).format(new Date(message.createdAt))}
                      </time>
                    </div>
                    <p>{message.text}</p>
                  </article>
                )) : <p className="support-chat-empty">{t.supportChatNoMessages}</p>}
              </div>
              {conversation.status === 'open' ? (
                <form className="support-chat-compose" onSubmit={sendMessage}>
                  <label htmlFor="support-chat-message">{t.supportChatMessageLabel}</label>
                  <div>
                    <textarea
                      id="support-chat-message"
                      value={draft}
                      maxLength={2000}
                      rows={2}
                      placeholder={t.supportChatPlaceholder}
                      onChange={(event) => setDraft(event.target.value)}
                      required
                    />
                    <button className="support-chat-send" type="submit" disabled={working || !draft.trim()}>
                      {t.supportChatSend}
                    </button>
                  </div>
                  <span>{draft.length}/2000</span>
                </form>
              ) : (
                <div className="support-chat-closed">
                  <p>{t.supportChatClosedNotice}</p>
                  <button type="button" className="support-chat-new" onClick={startNewConversation}>
                    {t.supportChatNew}
                  </button>
                </div>
              )}
            </>
          ) : active ? (
            <div className="support-chat-closed">
              <p className={error ? 'support-chat-error' : 'support-chat-empty'} role={error ? 'alert' : 'status'}>
                {error || t.supportChatLoading}
              </p>
              {error && (
                <button type="button" className="support-chat-new" onClick={startNewConversation}>
                  {t.supportChatNew}
                </button>
              )}
            </div>
          ) : (
            <button className="support-chat-start" type="button" onClick={startConversation} disabled={working}>
              {working ? t.supportChatStarting : t.supportChatStart}
            </button>
          )}
          {storageWarning && <p className="support-chat-warning" role="status">{t.supportChatStorageWarning}</p>}
          {error && <p className="support-chat-error" role="alert">{error}</p>}
        </div>
      )}
    </section>
  )
}
