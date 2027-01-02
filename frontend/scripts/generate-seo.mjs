import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { GUIDE_COPY, GUIDE_FAQS, HOME_COPY } from '../src/data/seoContent.js'

const configuredSiteUrl = process.env.VITE_SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL
const siteUrl = configuredSiteUrl
  ? new URL(configuredSiteUrl.startsWith('http') ? configuredSiteUrl : `https://${configuredSiteUrl}`)
  : null
const outputDirectory = resolve('dist')
const assetDirectory = resolve(outputDirectory, 'assets')

await mkdir(outputDirectory, { recursive: true })
const stylesheet = (await readdir(assetDirectory)).find((file) => /^index-.*\.css$/.test(file))
if (!stylesheet) throw new Error('The production stylesheet for the SEO pages was not generated.')

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character])
}

function createGuidePage(language) {
  const copy = GUIDE_COPY[language]
  const path = language === 'fr' ? '/guide-suivi-colis' : '/en/parcel-tracking-guide'
  const otherPath = language === 'fr' ? '/en/parcel-tracking-guide' : '/guide-suivi-colis'
  const title = `${copy.title} | Atlas`
  const canonical = siteUrl ? new URL(path, `${siteUrl.origin}/`).href : ''
  const citationUrl = canonical || path
  const citationMarkup = escapeHtml(`<a href="${citationUrl}">${copy.citationLinkLabel}</a>`)
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: 'Atlas',
        ...(siteUrl ? { url: new URL('/', `${siteUrl.origin}/`).href } : {}),
        inLanguage: language,
      },
      {
        '@type': 'WebApplication',
        name: 'Atlas',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Any',
        inLanguage: language,
        ...(siteUrl ? { url: new URL('/', `${siteUrl.origin}/`).href } : {}),
        description: GUIDE_COPY[language].lead,
      },
      {
        '@type': 'Article',
        headline: copy.title,
        description: copy.lead,
        inLanguage: language,
        ...(canonical ? { mainEntityOfPage: canonical } : {}),
        author: { '@type': 'Organization', name: 'Atlas' },
        publisher: {
          '@type': 'Organization',
          name: 'Atlas',
          ...(siteUrl ? { url: new URL('/', `${siteUrl.origin}/`).href } : {}),
        },
      },
      ...(siteUrl
        ? [{
            '@type': 'BreadcrumbList',
            itemListElement: [
              {
                '@type': 'ListItem',
                position: 1,
                name: language === 'fr' ? 'Accueil' : 'Home',
                item: new URL('/', `${siteUrl.origin}/`).href,
              },
              {
                '@type': 'ListItem',
                position: 2,
                name: copy.title,
                item: canonical,
              },
            ],
          }]
        : []),
      {
        '@type': 'FAQPage',
        mainEntity: GUIDE_FAQS[language].map(({ question, answer }) => ({
          '@type': 'Question',
          name: question,
          acceptedAnswer: { '@type': 'Answer', text: answer },
        })),
      },
    ],
  }
  const alternateLinks = siteUrl
    ? `<link rel="alternate" hreflang="fr" href="${new URL('/guide-suivi-colis', `${siteUrl.origin}/`).href}" />
    <link rel="alternate" hreflang="en" href="${new URL('/en/parcel-tracking-guide', `${siteUrl.origin}/`).href}" />
    <link rel="alternate" hreflang="x-default" href="${new URL('/guide-suivi-colis', `${siteUrl.origin}/`).href}" />`
    : ''
  const canonicalLink = canonical ? `<link rel="canonical" href="${canonical}" />` : ''
  const openGraphUrl = canonical ? `<meta property="og:url" content="${canonical}" />` : ''
  const originText = language === 'fr' ? 'Suivi international' : 'International tracking'
  const footerText = language === 'fr' ? 'Suivi de colis' : 'Parcel tracking'
  const statuses = copy.statuses.map(([status, description]) => `
            <div><dt>${escapeHtml(status)}</dt><dd>${escapeHtml(description)}</dd></div>`).join('')
  const steps = copy.steps.map((step) => `            <li>${escapeHtml(step)}</li>`).join('\n')
  const faqs = GUIDE_FAQS[language].map(({ question, answer }) => `
            <details><summary>${escapeHtml(question)}</summary><p>${escapeHtml(answer)}</p></details>`).join('')

  return `<!doctype html>
<html lang="${language}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="${escapeHtml(copy.lead)}" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <meta name="theme-color" content="#f7f7f2" />
    <title>${escapeHtml(title)}</title>
    ${canonicalLink}
    ${alternateLinks}
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="Atlas" />
    <meta property="og:locale" content="${language === 'fr' ? 'fr_FR' : 'en_GB'}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(copy.lead)}" />
    ${openGraphUrl}
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(copy.lead)}" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="stylesheet" href="/assets/${stylesheet}" />
    <script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, '\\u003c')}</script>
  </head>
  <body>
    <div class="guide-page">
      <header class="site-header">
        <div class="site-header-inner">
          <a href="/" class="brand" aria-label="Atlas, accueil">
            <svg class="brand-globe" viewBox="0 0 40 40" aria-hidden="true">
              <circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" stroke-width="1.6" />
              <ellipse cx="20" cy="20" rx="7" ry="16" fill="none" stroke="currentColor" stroke-width="1.4" />
              <path d="M5 15h30M5 25h30" fill="none" stroke="currentColor" stroke-width="1.4" />
            </svg>
            <span class="brand-copy"><span class="brand-name">ATLAS</span><span class="brand-caption">${originText}</span></span>
          </a>
          <nav class="site-nav" aria-label="${language === 'fr' ? 'Navigation principale' : 'Main navigation'}">
            <a href="/">${language === 'fr' ? 'Suivi' : 'Track'}</a>
            <a href="${path}" aria-current="page">Guide</a>
            <a href="${language === 'fr' ? '/en/parcel-tracking-guide' : '/guide-suivi-colis'}">${language === 'fr' ? 'English' : 'Français'}</a>
          </nav>
        </div>
      </header>
      <main class="guide-main">
        <header class="guide-intro">
          <p class="eyebrow">${escapeHtml(copy.eyebrow)}</p>
          <h1>${escapeHtml(copy.title)}</h1>
          <p>${escapeHtml(copy.lead)}</p>
        </header>
        <article class="guide-article">
          <section><h2>${escapeHtml(copy.numberTitle)}</h2><p>${escapeHtml(copy.numberText)}</p></section>
          <section><h2>${escapeHtml(copy.stepsTitle)}</h2><ol>
${steps}
          </ol></section>
          <section><h2>${escapeHtml(copy.statusTitle)}</h2><dl class="guide-status-list">
${statuses}
          </dl></section>
          <section><h2>${escapeHtml(copy.modesTitle)}</h2><p>${escapeHtml(copy.modesText)}</p></section>
          <section class="guide-limits"><h2>${escapeHtml(copy.limitsTitle)}</h2><p>${escapeHtml(copy.limitsText)}</p></section>
          <section class="guide-faq"><h2>${escapeHtml(copy.faqTitle)}</h2>
${faqs}
          </section>
          <section class="guide-citation"><h2>${escapeHtml(copy.citationTitle)}</h2>
            <p>${escapeHtml(copy.citationText)}</p>
            <pre><code>${citationMarkup}</code></pre>
          </section>
          <a class="guide-action" href="/#demo-fleet">${escapeHtml(copy.action)} <span aria-hidden="true">→</span></a>
        </article>
      </main>
      <footer class="site-footer"><span>ATLAS <span class="footer-divider">/</span> ${footerText}</span><a href="${otherPath}">${language === 'fr' ? 'Read in English' : 'Lire en français'}</a></footer>
    </div>
  </body>
</html>`
}

if (siteUrl) {
  const homePath = resolve(outputDirectory, 'index.html')
  const homeHtml = await readFile(homePath, 'utf8')
  const homeUrl = new URL('/', `${siteUrl.origin}/`).href
  const homeStructuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: 'Atlas',
        url: homeUrl,
        inLanguage: 'fr',
      },
      {
        '@type': 'WebApplication',
        name: 'Atlas',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Any',
        url: homeUrl,
        inLanguage: 'fr',
        description: HOME_COPY.fr.description,
      },
    ],
  }
  const homeSeoTags = `
    <link rel="canonical" href="${escapeHtml(homeUrl)}" />
    <meta property="og:url" content="${escapeHtml(homeUrl)}" />
    <script type="application/ld+json">${JSON.stringify(homeStructuredData).replace(/</g, '\\u003c')}</script>`
  if (!homeHtml.includes('</head>')) {
    throw new Error('The production home page is missing its closing head tag.')
  }
  await writeFile(homePath, homeHtml.replace('</head>', `${homeSeoTags}\n  </head>`), 'utf8')
}

for (const language of ['fr', 'en']) {
  const pageDirectory = language === 'fr'
    ? resolve(outputDirectory, 'guide-suivi-colis')
    : resolve(outputDirectory, 'en', 'parcel-tracking-guide')
  await mkdir(pageDirectory, { recursive: true })
  await writeFile(join(pageDirectory, 'index.html'), createGuidePage(language), 'utf8')
}

let robots = 'User-agent: *\nAllow: /\nDisallow: /api/\n'
if (siteUrl) {
  const origin = siteUrl.origin
  const publicPaths = ['/', '/guide-suivi-colis', '/en/parcel-tracking-guide']
  const locations = publicPaths
    .map((path) => `  <url><loc>${new URL(path, `${origin}/`).href}</loc></url>`)
    .join('\n')
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${locations}\n</urlset>\n`
  await writeFile(resolve(outputDirectory, 'sitemap.xml'), sitemap, 'utf8')
  robots += `Sitemap: ${origin}/sitemap.xml\n`
} else if (process.env.VERCEL) {
  throw new Error('Configure VITE_SITE_URL or enable VERCEL_PROJECT_PRODUCTION_URL to build the production sitemap.')
} else {
  console.warn('Sitemap skipped for this local build; set VITE_SITE_URL to generate it.')
}

await writeFile(resolve(outputDirectory, 'robots.txt'), robots, 'utf8')
