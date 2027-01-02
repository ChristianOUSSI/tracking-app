import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../authContext.js'
import { useLocale } from '../localeContext.js'

export default function SiteHeader() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { language, t, changeLanguage, preferenceError } = useLocale()
  const { user, loading } = useAuth()
  const isGuide = pathname === '/guide-suivi-colis' || pathname === '/en/parcel-tracking-guide'
  const activeLanguage = isGuide
    ? pathname === '/en/parcel-tracking-guide' ? 'en' : 'fr'
    : language
  const guidePath = activeLanguage === 'en' ? '/en/parcel-tracking-guide' : '/guide-suivi-colis'

  function toggleLanguage() {
    const nextLanguage = activeLanguage === 'fr' ? 'en' : 'fr'
    changeLanguage(nextLanguage)
    if (isGuide) {
      navigate(nextLanguage === 'en' ? '/en/parcel-tracking-guide' : '/guide-suivi-colis')
    }
  }

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link to="/" className="brand" aria-label="Atlas, accueil">
          <svg className="brand-globe" viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <ellipse cx="20" cy="20" rx="7" ry="16" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M5 15h30M5 25h30" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
          <span className="brand-copy">
            <span className="brand-name">ATLAS</span>
            <span className="brand-caption">SUIVI INTERNATIONAL</span>
          </span>
        </Link>

        <nav className="site-nav" aria-label="Navigation principale">
          <Link to="/" aria-current={pathname === '/' ? 'page' : undefined}>
            {t.navTrack}
          </Link>
          <Link to={guidePath} aria-current={isGuide ? 'page' : undefined}>
            {t.navGuide}
          </Link>
          <Link to="/account" aria-current={pathname === '/account' ? 'page' : undefined}>
            {t.navAccount}
          </Link>
          {!loading && !user && (
            <Link to="/login" aria-current={pathname === '/login' ? 'page' : undefined}>
              {t.navSignIn}
            </Link>
          )}
          <button
            className="locale-toggle"
            type="button"
            onClick={toggleLanguage}
            aria-label={`${t.language}: ${activeLanguage === 'fr' ? 'English' : 'Français'}`}
            title={t.language}
          >
            {activeLanguage === 'fr' ? 'EN' : 'FR'}
          </button>
        </nav>
        {preferenceError && (
          <p className="preference-error" role="status">{preferenceError}</p>
        )}
      </div>
    </header>
  )
}
