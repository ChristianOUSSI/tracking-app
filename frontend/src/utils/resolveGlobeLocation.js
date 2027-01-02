import countryCoordinates from '../data/countryCoordinates.js'

const CITY_COORDINATES = Object.freeze({
  abidjan: [5.36, -4.0083],
  accra: [5.6037, -0.187],
  amsterdam: [52.3676, 4.9041],
  auckland: [-36.8509, 174.7645],
  bangkok: [13.7563, 100.5018],
  beijing: [39.9042, 116.4074],
  berlin: [52.52, 13.405],
  bogota: [4.711, -74.0721],
  brussels: [50.8503, 4.3517],
  casablanca: [33.5731, -7.5898],
  cairo: [30.0444, 31.2357],
  cape_town: [-33.9249, 18.4241],
  cotonou: [6.3703, 2.3912],
  dakar: [14.7167, -17.4677],
  doha: [25.2854, 51.531],
  dijon: [47.322, 5.0415],
  dubai: [25.2048, 55.2708],
  dublin: [53.3498, -6.2603],
  frankfurt: [50.1109, 8.6821],
  geneva: [46.2044, 6.1432],
  hanoi: [21.0278, 105.8342],
  hong_kong: [22.3193, 114.1694],
  istanbul: [41.0082, 28.9784],
  jakarta: [-6.2088, 106.8456],
  johannesburg: [-26.2041, 28.0473],
  lagos: [6.5244, 3.3792],
  lima: [-12.0464, -77.0428],
  lisbon: [38.7223, -9.1393],
  london: [51.5072, -0.1276],
  los_angeles: [34.0522, -118.2437],
  lyon: [45.764, 4.8357],
  madrid: [40.4168, -3.7038],
  manila: [14.5995, 120.9842],
  marrakesh: [31.6295, -7.9811],
  melbourne: [-37.8136, 144.9631],
  mexico_city: [19.4326, -99.1332],
  miami: [25.7617, -80.1918],
  mumbai: [19.076, 72.8777],
  nairobi: [-1.2921, 36.8219],
  new_york: [40.7128, -74.006],
  paris: [48.8566, 2.3522],
  prague: [50.0755, 14.4378],
  rome: [41.9028, 12.4964],
  rotterdam: [51.9244, 4.4777],
  san_francisco: [37.7749, -122.4194],
  sao_paulo: [-23.5505, -46.6333],
  seoul: [37.5665, 126.978],
  shanghai: [31.2304, 121.4737],
  singapore: [1.3521, 103.8198],
  stockholm: [59.3293, 18.0686],
  sydney: [-33.8688, 151.2093],
  taipei: [25.033, 121.5654],
  tokyo: [35.6762, 139.6503],
  toronto: [43.6532, -79.3832],
  vancouver: [49.2827, -123.1207],
  vienna: [48.2082, 16.3738],
  warsaw: [52.2297, 21.0122],
  zurich: [47.3769, 8.5417],
})

function normalizeLocationName(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[’‘`]/g, "'")
    .toLowerCase()
}

function isValidCoordinates(latitude, longitude) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  )
}

function readProviderCoordinates(place) {
  const coordinates = place.coordinates
  const latitude = place.latitude ?? place.lat ?? coordinates?.latitude ?? coordinates?.lat
  const longitude = place.longitude ?? place.lon ?? coordinates?.longitude ?? coordinates?.lon
  const parsedLatitude = typeof latitude === 'number' ? latitude : Number.NaN
  const parsedLongitude = typeof longitude === 'number' ? longitude : Number.NaN

  return isValidCoordinates(parsedLatitude, parsedLongitude)
    ? {
        latitude: parsedLatitude,
        longitude: parsedLongitude,
        precision: place.precision === 'approximate' ? 'approximate' : 'exact',
      }
    : null
}

export function resolveGlobeLocation(place) {
  if (!place) return null

  const location =
    typeof place === 'string'
      ? (() => {
          const [city, ...countryParts] = place.split(',')
          return { city, country: countryParts.join(',').trim() }
        })()
      : place
  if (typeof location !== 'object') return null

  const providedCoordinates = readProviderCoordinates(location)
  if (providedCoordinates) return providedCoordinates

  const city = normalizeLocationName(location.city)
  const cityCoordinates = CITY_COORDINATES[city.replace(/\s+/g, '_')]
  if (cityCoordinates) {
    return {
      latitude: cityCoordinates[0],
      longitude: cityCoordinates[1],
      precision: 'city',
    }
  }

  const countryValue =
    typeof location.country === 'object'
      ? location.country.code || location.country.isoCode || location.country.name
      : location.country
  const countryKey = normalizeLocationName(countryValue)
  const fallback = countryCoordinates[countryKey]
  if (!fallback) return null

  return { latitude: fallback[0], longitude: fallback[1], precision: 'country' }
}

export const COUNTRY_GLOBE_POINTS = Object.entries(countryCoordinates)
  .filter(([code]) => /^[a-z]{2}$/.test(code))
  .map(([code, [latitude, longitude]]) => ({ code, latitude, longitude }))
