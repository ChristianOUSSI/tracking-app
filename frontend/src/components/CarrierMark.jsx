import './CarrierMark.css'
import { CARRIER_CATALOG } from '../data/carrierCatalog.js'

export default function CarrierMark({ code, name }) {
  const carrier = CARRIER_CATALOG.find((item) => item.code === code)
  if (carrier?.icon) {
    return (
      <span className="carrier-mark carrier-mark-brand" role="img" aria-label={`${name || carrier.name} logo`} data-carrier={code}>
        <svg viewBox="0 0 24 24" focusable="false">
          <path d={carrier.icon.path} fill={`#${carrier.icon.hex}`} />
        </svg>
        <span className="carrier-brand-name">{name || carrier.name}</span>
      </span>
    )
  }

  return (
    <span
      className="carrier-mark carrier-mark-wordmark"
      role="img"
      aria-label={`${name || code || 'Carrier'} logo`}
      data-carrier={code}
    >
      <span>{carrier?.logoText || name || code}</span>
    </span>
  )
}
