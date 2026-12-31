import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useLocale } from '../localeContext.js'
import './ParcelMap.css'

const MAPBOX_TOKEN = (import.meta.env.VITE_MAPBOX_TOKEN || '').trim()
const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()
let googleMapsConfigured = false

function validPosition(position) {
  return Number.isFinite(position?.latitude) &&
    Number.isFinite(position?.longitude) &&
    position.latitude >= -90 && position.latitude <= 90 &&
    position.longitude >= -180 && position.longitude <= 180
}

function getTileConfiguration(layer) {
  if (layer === 'mapbox-satellite' || layer === 'mapbox-street') {
    const style = layer === 'mapbox-satellite' ? 'satellite-v9' : 'streets-v12'
    return {
      url: `https://api.mapbox.com/styles/v1/mapbox/${style}/tiles/256/{z}/{x}/{y}?access_token=${encodeURIComponent(MAPBOX_TOKEN)}`,
      options: {
        maxZoom: 20,
        attribution: layer === 'mapbox-satellite'
          ? '© <a href="https://www.mapbox.com/" target="_blank" rel="noreferrer">Mapbox</a> © Maxar'
          : '© <a href="https://www.mapbox.com/" target="_blank" rel="noreferrer">Mapbox</a> © OpenStreetMap',
      },
    }
  }
  if (layer === 'satellite') {
    return {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      options: {
        maxZoom: 19,
        attribution: 'Imagery © <a href="https://www.esri.com/" target="_blank" rel="noreferrer">Esri</a>, Vantor, Earthstar Geographics, and the GIS User Community',
      },
    }
  }
  return {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    },
  }
}

function createLeafletMarkerIcon(kind) {
  const markerContent = {
    origin: '<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M20 2C10.7 2 3 9.5 3 18.7c0 12.5 17 27.1 17 27.1s17-14.6 17-27.1C37 9.5 29.3 2 20 2Z" fill="#355B49" stroke="#fff" stroke-width="2.5"/><circle cx="20" cy="19" r="7" fill="#fff"/><path d="m17 19 2 2 4-5" fill="none" stroke="#355B49" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    destination: '<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M20 2C10.7 2 3 9.5 3 18.7c0 12.5 17 27.1 17 27.1s17-14.6 17-27.1C37 9.5 29.3 2 20 2Z" fill="#B27C45" stroke="#fff" stroke-width="2.5"/><circle cx="20" cy="19" r="8" fill="#fff"/><path d="M20 13v12m-5-7h10" stroke="#B27C45" stroke-width="2" stroke-linecap="round"/></svg>',
    parcel: '<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M20 2C10.7 2 3 9.5 3 18.7c0 12.5 17 27.1 17 27.1s17-14.6 17-27.1C37 9.5 29.3 2 20 2Z" fill="#A3543B" stroke="#fff" stroke-width="2.5"/><path d="m20 10 8 4.3v9.2l-8 4.3-8-4.3v-9.2l8-4.3Z" fill="#fff"/><path d="m12 14.3 8 4.4 8-4.4M20 18.7v9.1m-4-11.3 8 4.4" fill="none" stroke="#A3543B" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  }[kind]
  return L.divIcon({
    className: `parcel-map-marker parcel-map-marker-${kind}`,
    html: markerContent,
    iconSize: [40, 48],
    iconAnchor: [20, 46],
  })
}

function createGoogleMarkerIcon(kind, googleMaps) {
  const fill = { origin: '#355B49', destination: '#B27C45', parcel: '#A3543B' }[kind]
  const inner = kind === 'parcel'
    ? '<path d="m20 11 8 4v9l-8 4-8-4v-9l8-4Z" fill="white"/><path d="m12 15 8 4 8-4m-8 4v9" fill="none" stroke="#A3543B" stroke-width="1.5"/>'
    : `<circle cx="20" cy="19" r="8" fill="white"/><text x="20" y="23" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="700" fill="${fill}">${kind === 'origin' ? 'A' : 'B'}</text>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="48" viewBox="0 0 40 48"><path d="M20 2C10.7 2 3 9.5 3 18.7c0 12.5 17 27.1 17 27.1s17-14.6 17-27.1C37 9.5 29.3 2 20 2Z" fill="${fill}" stroke="white" stroke-width="2.5"/>${inner}</svg>`
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new googleMaps.Size(40, 48),
    anchor: new googleMaps.Point(20, 46),
  }
}

export default function ParcelMap({
  origin,
  destination,
  position,
  layerType,
  onLayerTypeChange,
  editable = false,
  onPositionChange,
}) {
  const { t } = useLocale()
  const mapElement = useRef(null)
  const onPositionChangeRef = useRef(onPositionChange)
  const [mapError, setMapError] = useState('')

  useEffect(() => {
    onPositionChangeRef.current = onPositionChange
  }, [onPositionChange])

  useEffect(() => {
    if (!mapElement.current) return undefined

    let disposed = false
    let cleanup = () => {}
    setMapError('')

    const routePoints = [origin, destination].filter(validPosition)
    const centerPoint = validPosition(position)
      ? position
      : routePoints[0] || { latitude: 0, longitude: 0 }

    async function initializeMap() {
      if (layerType.startsWith('google-')) {
        const { importLibrary, setOptions } = await import('@googlemaps/js-api-loader')
        if (!googleMapsConfigured) {
          setOptions({ key: GOOGLE_MAPS_API_KEY, v: 'weekly' })
          googleMapsConfigured = true
        }
        const [mapsLibrary] = await Promise.all([
          importLibrary('maps'),
          importLibrary('marker'),
        ])
        if (disposed) return

        const googleMaps = window.google.maps
        const { Map, Polyline } = mapsLibrary
        const { Marker } = googleMaps
        if (!Marker) throw new Error(t.mapLoadError)
        const map = new Map(mapElement.current, {
          center: { lat: centerPoint.latitude, lng: centerPoint.longitude },
          zoom: 3,
          mapTypeId: layerType === 'google-satellite' ? 'satellite' : 'roadmap',
          streetViewControl: false,
          fullscreenControl: true,
          mapTypeControl: true,
        })
        const markers = []
        const listeners = []
        let routeLine = null

        if (routePoints.length === 2) {
          routeLine = new Polyline({
            path: routePoints.map((point) => ({ lat: point.latitude, lng: point.longitude })),
            strokeColor: '#365b49',
            strokeOpacity: 0.8,
            strokeWeight: 3,
            map,
          })
        }
        routePoints.forEach((point, index) => {
          markers.push(new Marker({
            map,
            position: { lat: point.latitude, lng: point.longitude },
            title: index === 0 ? t.origin : t.destination,
            icon: createGoogleMarkerIcon(index === 0 ? 'origin' : 'destination', googleMaps),
          }))
        })
        if (validPosition(position)) {
          const currentMarker = new Marker({
            map,
            position: { lat: position.latitude, lng: position.longitude },
            title: t.parcelPosition,
            icon: createGoogleMarkerIcon('parcel', googleMaps),
            draggable: editable,
          })
          markers.push(currentMarker)
          if (editable) {
            listeners.push(currentMarker.addListener('dragend', (event) => {
              onPositionChangeRef.current?.({
                latitude: event.latLng.lat(),
                longitude: event.latLng.lng(),
                precision: 'approximate',
              })
            }))
          }
        }
        if (editable) {
          listeners.push(map.addListener('click', (event) => {
            if (!event.latLng) return
            onPositionChangeRef.current?.({
              latitude: event.latLng.lat(),
              longitude: event.latLng.lng(),
              precision: 'approximate',
            })
          }))
        }
        if (routePoints.length > 1) {
          const bounds = new googleMaps.LatLngBounds()
          routePoints.forEach((point) => bounds.extend({ lat: point.latitude, lng: point.longitude }))
          if (validPosition(position)) bounds.extend({ lat: position.latitude, lng: position.longitude })
          map.fitBounds(bounds, 28)
          listeners.push(googleMaps.event.addListenerOnce(map, 'idle', () => {
            if (map.getZoom() > 5) map.setZoom(5)
          }))
        }
        cleanup = () => {
          listeners.forEach((listener) => googleMaps.event.removeListener(listener))
          markers.forEach((marker) => marker.setMap(null))
          routeLine?.setMap(null)
        }
        return
      }

      const map = L.map(mapElement.current, {
        zoomControl: true,
        scrollWheelZoom: true,
        attributionControl: true,
      })
      const tileConfiguration = getTileConfiguration(layerType)
      const layer = L.tileLayer(tileConfiguration.url, tileConfiguration.options).addTo(map)
      layer.on('tileerror', () => setMapError(t.mapLoadError))
      map.setView([centerPoint.latitude, centerPoint.longitude], 3)

      if (routePoints.length === 2) {
        L.polyline(routePoints.map((point) => [point.latitude, point.longitude]), {
          color: '#365b49',
          weight: 3,
          opacity: 0.8,
          dashArray: '7 8',
        }).addTo(map)
      }
      routePoints.forEach((point, index) => {
        L.marker([point.latitude, point.longitude], {
          icon: createLeafletMarkerIcon(index === 0 ? 'origin' : 'destination'),
          title: index === 0 ? t.origin : t.destination,
          keyboard: true,
        }).addTo(map)
      })

      if (validPosition(position)) {
        const currentMarker = L.marker([position.latitude, position.longitude], {
          icon: createLeafletMarkerIcon('parcel'),
          title: t.parcelPosition,
          draggable: editable,
          keyboard: true,
        }).addTo(map)
        if (editable) {
          currentMarker.on('dragend', () => {
            const point = currentMarker.getLatLng()
            onPositionChangeRef.current?.({
              latitude: point.lat,
              longitude: point.lng,
              precision: 'approximate',
            })
          })
        }
      }
      if (editable) {
        map.on('click', (event) => {
          onPositionChangeRef.current?.({
            latitude: event.latlng.lat,
            longitude: event.latlng.lng,
            precision: 'approximate',
          })
        })
      }

      const boundsPoints = [...routePoints]
      if (validPosition(position)) boundsPoints.push(position)
      if (boundsPoints.length > 1) {
        map.fitBounds(boundsPoints.map((point) => [point.latitude, point.longitude]), {
          padding: [28, 28],
          maxZoom: 5,
        })
      }
      cleanup = () => map.remove()
    }

    initializeMap().catch((error) => {
      if (!disposed) setMapError(error.message || t.mapLoadError)
    })

    return () => {
      disposed = true
      cleanup()
    }
  }, [destination, editable, layerType, origin, position, t])

  return (
    <div className="parcel-map">
      <div className="parcel-map-toolbar">
        <label htmlFor="parcel-map-layer">{t.mapLayer}</label>
        <select
          id="parcel-map-layer"
          value={layerType}
          onChange={(event) => onLayerTypeChange(event.target.value)}
        >
          <option value="satellite">{t.mapSatellite}</option>
          <option value="street">{t.mapStreet}</option>
          {MAPBOX_TOKEN && (
            <>
              <option value="mapbox-satellite">{t.mapboxSatellite}</option>
              <option value="mapbox-street">{t.mapboxStreet}</option>
            </>
          )}
          {GOOGLE_MAPS_API_KEY && (
            <>
              <option value="google-satellite">{t.googleSatellite}</option>
              <option value="google-street">{t.googleStreet}</option>
            </>
          )}
        </select>
      </div>
      {mapError && <p className="parcel-map-error" role="status">{mapError}</p>}
      <div className="parcel-map-canvas" ref={mapElement} role="application" aria-label={t.mapDescription} />
      {editable && <p className="parcel-map-hint">{t.mapEditHint}</p>}
    </div>
  )
}
