import { sortTrackingEvents } from '../utils/trackingEvents.js'
import { formatPlace } from '../utils/formatPlace.js'
import './Timeline.css'

function formatDate(timestamp, language) {
  return new Date(timestamp).toLocaleString(language === 'fr' ? 'fr-FR' : 'en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
  })
}

export default function Timeline({ events, language = 'fr', emptyLabel = 'Aucun événement de suivi pour le moment.' }) {
  if (!events?.length) {
    return <p className="timeline-empty">{emptyLabel}</p>
  }

  const ordered = sortTrackingEvents(events)

  return (
    <ol className="timeline">
      {ordered.map((event, index) => (
        <li
          key={`${event.timestamp}-${index}`}
          className={`timeline-step${index === 0 ? ' timeline-step-current' : ''}`}
        >
          <span className="timeline-marker" aria-hidden="true" />
          <div className="timeline-content">
            <p className="timeline-description">
              {language === 'en' && event.statusDescriptionEn
                ? event.statusDescriptionEn
                : event.statusDescription}
            </p>
            <p className="timeline-meta">
              {formatDate(event.timestamp, language)}
              {formatPlace(event.location, language) && ` · ${formatPlace(event.location, language)}`}
            </p>
          </div>
        </li>
      ))}
    </ol>
  )
}
