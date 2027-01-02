import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import SiteHeader from '../components/SiteHeader.jsx'
import { GUIDE_COPY, GUIDE_FAQS } from '../data/seoContent.js'
import { useLocale } from '../localeContext.js'
import './TrackingGuidePage.css'

export default function TrackingGuidePage() {
  const { pathname } = useLocation()
  const language = pathname.startsWith('/en/') ? 'en' : 'fr'
  const copy = GUIDE_COPY[language]
  const { language: preferredLanguage, changeLanguage } = useLocale()
  const configuredOrigin = import.meta.env.VITE_SITE_URL
  const citationOrigin = configuredOrigin
    ? new URL(configuredOrigin.startsWith('http') ? configuredOrigin : `https://${configuredOrigin}`)
    : new URL(window.location.origin)
  const citationUrl = new URL(pathname, citationOrigin).href
  const citationMarkup = `<a href="${citationUrl}">${copy.citationLinkLabel}</a>`

  useEffect(() => {
    if (preferredLanguage !== language) changeLanguage(language)
  }, [changeLanguage, language, preferredLanguage])

  return (
    <div className="guide-page">
      <SiteHeader />
      <main className="guide-main">
        <header className="guide-intro">
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p>{copy.lead}</p>
        </header>

        <article className="guide-article">
          <section>
            <h2>{copy.numberTitle}</h2>
            <p>{copy.numberText}</p>
          </section>
          <section>
            <h2>{copy.stepsTitle}</h2>
            <ol>
              {copy.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          </section>
          <section>
            <h2>{copy.statusTitle}</h2>
            <dl className="guide-status-list">
              {copy.statuses.map(([status, description]) => (
                <div key={status}>
                  <dt>{status}</dt>
                  <dd>{description}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section>
            <h2>{copy.modesTitle}</h2>
            <p>{copy.modesText}</p>
          </section>
          <section className="guide-limits">
            <h2>{copy.limitsTitle}</h2>
            <p>{copy.limitsText}</p>
          </section>
          <section className="guide-faq" aria-labelledby="guide-faq-title">
            <h2 id="guide-faq-title">{copy.faqTitle}</h2>
            {GUIDE_FAQS[language].map(({ question, answer }) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </section>
          <section className="guide-citation" aria-labelledby="guide-citation-title">
            <h2 id="guide-citation-title">{copy.citationTitle}</h2>
            <p>{copy.citationText}</p>
            <pre><code>{citationMarkup}</code></pre>
          </section>
          <Link className="guide-action" to="/#demo-fleet">
            {copy.action} <span aria-hidden="true">→</span>
          </Link>
        </article>
      </main>
      <footer className="site-footer">
        <span>ATLAS <span className="footer-divider">/</span> {language === 'fr' ? 'SUIVI DE COLIS' : 'PARCEL TRACKING'}</span>
        <Link to={language === 'fr' ? '/en/parcel-tracking-guide' : '/guide-suivi-colis'}>
          {language === 'fr' ? 'Read in English' : 'Lire en français'}
        </Link>
      </footer>
    </div>
  )
}
