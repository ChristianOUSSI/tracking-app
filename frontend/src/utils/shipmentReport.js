import { formatPlace } from './formatPlace.js'
import { getLatestTrackingEvent } from './trackingEvents.js'

function safeCell(value) {
  const text = String(value ?? '')
  const firstVisibleCharacter = text.trimStart()[0]
  const spreadsheetSafe = ['=', '+', '-', '@'].includes(firstVisibleCharacter)
    ? `'${text}`
    : text
  return `"${spreadsheetSafe.replaceAll('"', '""')}"`
}

function formatDate(timestamp, locale) {
  if (!timestamp || Number.isNaN(Date.parse(timestamp))) return ''
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp))
}

export function formatShipmentCsv(shipments, {
  language,
  headers,
  statusLabels,
  transportModeLabels = {},
  unknownStatus,
}) {
  const locale = language === 'en' ? 'en-GB' : 'fr-FR'
  const rows = [
    headers,
    ...shipments.map((item) => {
      const shipment = item.result?.shipment
      const latestEvent = getLatestTrackingEvent(item.result?.events)
      const currentStatus = shipment?.currentStatus || item.currentStatus
      return [
        item.trackingNumber,
        item.label,
        statusLabels[currentStatus] || currentStatus || unknownStatus,
        item.result?.carrier?.name,
        transportModeLabels[shipment?.transportMode || item.transportMode] ||
          shipment?.transportMode ||
          item.transportMode ||
          '',
        shipment?.origin ? formatPlace(shipment.origin, language) : '',
        shipment?.destination ? formatPlace(shipment.destination, language) : '',
        latestEvent?.statusDescription,
        formatDate(latestEvent?.timestamp, locale),
      ]
    }),
  ]

  return `\uFEFF${rows.map((row) => row.map(safeCell).join(',')).join('\r\n')}\r\n`
}
