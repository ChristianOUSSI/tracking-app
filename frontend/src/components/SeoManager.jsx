import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { GUIDE_COPY, GUIDE_FAQS, HOME_COPY } from '../data/seoContent.js'
import { useLocale } from '../localeContext.js'

function setMeta(attribute, key, content) {
  let element = document.head.querySelector(`meta[${attribute}="${key}"]`)
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, key)
    document.head.append(element)
  }
  element.setAttribute('content', content)
}

function setCanonical(href) {
  let element = document.head.querySelector('link[rel="canonical"]')
  if (!href) {
    element?.remove()
    return
  }
  if (!element) {
    element = document.createElement('link')
    element.rel = 'canonical'
    document.head.append(element)
  }
  element.href = href
}

function setAlternateLinks(links) {
  document.head.querySelectorAll('link[hreflang]').forEach((element) => element.remove())
  for (const [language, href] of Object.entries(links)) {
    const element = document.createElement('link')
    element.rel = 'alternate'
    element.hreflang = language
    element.href = href
    document.head.append(element)
  }
}

function getSiteUrl(pathname) {
  const configuredOrigin = import.meta.env.VITE_SITE_URL
  const origin = configuredOrigin
    ? new URL(configuredOrigin.startsWith('http') ? configuredOrigin : `https://${configuredOrigin}`)
    : new URL(window.location.origin)
  return new URL(pathname, origin).href
}

export default function SeoManager() {
  const { pathname } = useLocation()
  const { language } = useLocale()

  useEffect(() => {
    const guideLanguage = pathname.startsWith('/en/') ? 'en' : 'fr'
    const guide = pathname === '/guide-suivi-colis' || pathname === '/en/parcel-tracking-guide'
    const indexable = pathname === '/' || guide
    const pageLanguage = guide ? guideLanguage : language
    const metadata = guide
      ? {
          title: `${GUIDE_COPY[guideLanguage].title} | Atlas`,
          description: GUIDE_COPY[guideLanguage].lead,
        }
      : HOME_COPY[pageLanguage]
    const canonical = indexable ? getSiteUrl(pathname) : ''
    const guideAlternates = guide
      ? {
          fr: getSiteUrl('/guide-suivi-colis'),
          en: getSiteUrl('/en/parcel-tracking-guide'),
          'x-default': getSiteUrl('/guide-suivi-colis'),
        }
      : {}

    document.documentElement.lang = pageLanguage
    document.title = metadata.title
    setMeta('name', 'description', metadata.description)
    setMeta('name', 'robots', indexable ? 'index, follow, max-image-preview:large' : 'noindex, nofollow')
    setMeta('property', 'og:type', guide ? 'article' : 'website')
    setMeta('property', 'og:site_name', 'Atlas')
    setMeta('property', 'og:locale', pageLanguage === 'fr' ? 'fr_FR' : 'en_GB')
    setMeta('property', 'og:title', metadata.title)
    setMeta('property', 'og:description', metadata.description)
    setMeta('name', 'twitter:card', 'summary')
    setMeta('name', 'twitter:title', metadata.title)
    setMeta('name', 'twitter:description', metadata.description)
    if (canonical) setMeta('property', 'og:url', canonical)
    else document.head.querySelector('meta[property="og:url"]')?.remove()
    setCanonical(canonical)
    setAlternateLinks(guideAlternates)

    document.getElementById('atlas-route-schema')?.remove()
    if (indexable) {
      const schema = document.createElement('script')
      schema.id = 'atlas-route-schema'
      schema.type = 'application/ld+json'
      schema.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebSite',
            name: 'Atlas',
            url: getSiteUrl('/'),
            inLanguage: pageLanguage,
          },
          {
            '@type': 'WebApplication',
            name: 'Atlas',
            applicationCategory: 'BusinessApplication',
            operatingSystem: 'Any',
            inLanguage: pageLanguage,
            url: getSiteUrl('/'),
            description: HOME_COPY[pageLanguage].description,
          },
          ...(guide
            ? [
                {
                  '@type': 'Article',
                  headline: GUIDE_COPY[guideLanguage].title,
                  description: GUIDE_COPY[guideLanguage].lead,
                  inLanguage: guideLanguage,
                  mainEntityOfPage: canonical,
                  author: { '@type': 'Organization', name: 'Atlas' },
                  publisher: { '@type': 'Organization', name: 'Atlas', url: getSiteUrl('/') },
                },
                {
                  '@type': 'BreadcrumbList',
                  itemListElement: [
                    {
                      '@type': 'ListItem',
                      position: 1,
                      name: guideLanguage === 'fr' ? 'Accueil' : 'Home',
                      item: getSiteUrl('/'),
                    },
                    {
                      '@type': 'ListItem',
                      position: 2,
                      name: GUIDE_COPY[guideLanguage].title,
                      item: canonical,
                    },
                  ],
                },
                {
                  '@type': 'FAQPage',
                  mainEntity: GUIDE_FAQS[guideLanguage].map(({ question, answer }) => ({
                    '@type': 'Question',
                    name: question,
                    acceptedAnswer: { '@type': 'Answer', text: answer },
                  })),
                },
              ]
            : []),
        ],
      })
      document.head.append(schema)
    }
  }, [language, pathname])

  return null
}
