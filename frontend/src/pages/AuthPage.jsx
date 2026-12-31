import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import SiteHeader from '../components/SiteHeader.jsx'
import { useAuth } from '../authContext.js'
import { useLocale } from '../localeContext.js'
import './AuthPage.css'

export default function AuthPage({ mode }) {
  const { t } = useLocale()
  const { configured, loading, user, supabase } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const isSignup = mode === 'signup'
  const isRecovery = mode === 'recovery'
  const isPasswordUpdate = isRecovery && searchParams.get('update') === '1' && Boolean(user)
  const title = isPasswordUpdate
    ? t.authUpdatePasswordTitle
    : isSignup
      ? t.authSignUpTitle
      : isRecovery
        ? t.authRecoveryTitle
        : t.authSignInTitle

  async function submit(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!configured || !supabase) {
      setError(t.authNotConfigured)
      return
    }
    if ((isSignup || isPasswordUpdate) && password !== passwordConfirm) {
      setError(t.authPasswordsDoNotMatch)
      return
    }

    setBusy(true)
    try {
      if (isRecovery) {
        if (isPasswordUpdate) {
          const { error: requestError } = await supabase.auth.updateUser({ password })
          if (requestError) throw requestError
          navigate('/account', { replace: true })
          return
        }
        const { error: requestError } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/forgot-password?update=1`,
        })
        if (requestError) throw requestError
        setNotice(t.authRecoverySent)
      } else if (isSignup) {
        const { data, error: requestError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}/account` },
        })
        if (requestError) throw requestError
        if (data.session) {
          navigate('/account', { replace: true })
        } else {
          setNotice(t.authCheckEmail)
          setPassword('')
          setPasswordConfirm('')
        }
      } else {
        const { error: requestError } = await supabase.auth.signInWithPassword({ email, password })
        if (requestError) throw requestError
        navigate('/account', { replace: true })
      }
    } catch (requestError) {
      setError(requestError.message || t.authRequestFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <SiteHeader />
      <main className="auth-main">
        <section className="auth-card" aria-labelledby="auth-title">
          <div className="auth-card-intro">
            <p className="eyebrow">{t.authEyebrow}</p>
            <h1 id="auth-title">{title}</h1>
            <p>
              {!configured
                ? t.authLocalModeDescription
                : isPasswordUpdate
                ? t.authUpdatePasswordDescription
                : isSignup
                  ? t.authSignUpDescription
                  : isRecovery
                    ? t.authRecoveryDescription
                    : t.authSignInDescription}
            </p>
          </div>

          {!configured ? (
            <div className="auth-feedback auth-local-mode" role="status">
              <strong>{t.authLocalModeTitle}</strong>
              <Link to="/account">{t.authContinueWithoutAccount}</Link>
            </div>
          ) : user && !loading && !isPasswordUpdate ? (
            <div className="auth-feedback" role="status">
              <p>{t.authAlreadySignedIn}</p>
              <Link to="/account">{t.navAccount}</Link>
            </div>
          ) : (
            <form className="auth-form" onSubmit={submit}>
              {!isPasswordUpdate && (
                <label>
                  <span>{t.authEmail}</span>
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </label>
              )}
              {(!isRecovery || isPasswordUpdate) && (
                <label>
                  <span>{t.authPassword}</span>
                  <input
                    type="password"
                    autoComplete={isSignup || isPasswordUpdate ? 'new-password' : 'current-password'}
                    minLength={12}
                    maxLength={256}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </label>
              )}
              {(isSignup || isPasswordUpdate) && (
                <label>
                  <span>{t.authPasswordConfirm}</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={256}
                    value={passwordConfirm}
                    onChange={(event) => setPasswordConfirm(event.target.value)}
                    required
                  />
                </label>
              )}
              <button className="auth-submit" type="submit" disabled={busy || loading}>
                {busy
                  ? t.authWorking
                  : isSignup
                    ? t.authSignUpAction
                    : isPasswordUpdate
                      ? t.authUpdatePasswordAction
                      : isRecovery
                        ? t.authRecoveryAction
                        : t.authSignInAction}
              </button>
            </form>
          )}

          {error && <p className="auth-feedback auth-feedback-error" role="alert">{error}</p>}
          {notice && <p className="auth-feedback" role="status">{notice}</p>}

          {configured && (
            <nav className="auth-links" aria-label={t.authNavigation}>
              {mode !== 'login' && <Link to="/login">{t.authSignInLink}</Link>}
              {mode !== 'signup' && <Link to="/signup">{t.authSignUpLink}</Link>}
              {!isRecovery && <Link to="/forgot-password">{t.authForgotPassword}</Link>}
            </nav>
          )}
          {configured && <p className="auth-privacy-note">{t.authPrivacyNote}</p>}
        </section>
      </main>
      <footer className="site-footer">
        <span>ATLAS <span className="footer-divider">/</span> {t.footerLabel}</span>
        <span>{t.footerTagline}</span>
      </footer>
    </div>
  )
}
