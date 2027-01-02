export const TRANSPORT_MODES = Object.freeze(['air', 'sea', 'rail', 'road', 'other'])

export function isSupportedTransportMode(value) {
  return TRANSPORT_MODES.includes(value)
}
