import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../authContext.js'
import { useLocale } from '../localeContext.js'

export default function SiteHeader() {
  const { pathname } = useLocation()
  const { language, t, changeLanguage, preferenceError } = useLocale()
  const { user, loading } = useAuth()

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
            onClick={() => changeLanguage(language === 'fr' ? 'en' : 'fr')}
            aria-label={`${t.language}: ${language === 'fr' ? 'English' : 'Français'}`}
            title={t.language}
          >
            {language === 'fr' ? 'EN' : 'FR'}
          </button>
        </nav>
        {preferenceError && (
          <p className="preference-error" role="status">{preferenceError}</p>
        )}
      </div>
    </header>
  )
}
