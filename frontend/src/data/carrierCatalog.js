import { siDeutschepost, siDhl, siDpd, siFedex, siUps, siUsps } from 'simple-icons'

export const CARRIER_CATALOG = Object.freeze([
  { code: 'fedex', name: 'FedEx', icon: siFedex },
  { code: 'dhl', name: 'DHL', icon: siDhl },
  { code: 'ups', name: 'UPS', icon: siUps },
  { code: 'usps', name: 'USPS', icon: siUsps },
  { code: 'dpd', name: 'DPD', icon: siDpd },
  { code: 'deutsche-post', name: 'Deutsche Post', icon: siDeutschepost },
  { code: 'colissimo', name: 'Colissimo', logoText: 'COLISSIMO' },
  { code: 'campost', name: 'CamPost', logoText: 'CAMPOST' },
  { code: 'chronopost', name: 'Chronopost', logoText: 'chrono post' },
  { code: 'gls', name: 'GLS', logoText: 'GLS' },
  { code: 'tnt', name: 'TNT', logoText: 'TNT' },
  { code: 'aramex', name: 'Aramex', logoText: 'aramex' },
  { code: 'royal-mail', name: 'Royal Mail', logoText: 'ROYAL MAIL' },
  { code: 'canada-post', name: 'Canada Post', logoText: 'CANADA POST' },
  { code: 'japan-post', name: 'Japan Post', logoText: 'JAPAN POST' },
  { code: 'china-post', name: 'China Post', logoText: 'CHINA POST' },
  { code: 'australia-post', name: 'Australia Post', logoText: 'AUSTRALIA POST' },
  { code: 'la-poste', name: 'La Poste', logoText: 'La Poste' },
])
