import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useLocale } from '../localeContext.js'
import './ParcelMap.css'

function validPosition(position) {
  return Number.isFinite(position?.latitude) &&
    Number.isFinite(position?.longitude) &&
    position.latitude >= -90 && position.latitude <= 90 &&
    position.longitude >= -180 && position.longitude <= 180
}

function getTileConfiguration(layer) {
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
  return L.divIcon({
    className: `parcel-map-marker parcel-map-marker-${kind}`,
    html: '<span></span>',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  })
}

export default function ParcelMap({
  origin,
  destination,
  position,
  editable = false,
  onPositionChange,
}) {
  const { t } = useLocale()
  const mapElement = useRef(null)
  const onPositionChangeRef = useRef(onPositionChange)
  const [layerType, setLayerType] = useState('satellite')
  const [mapError, setMapError] = useState('')

  useEffect(() => {
    onPositionChangeRef.current = onPositionChange
  }, [onPositionChange])

  useEffect(() => {
    if (!mapElement.current) return undefined

    let cleanup = () => {}
    setMapError('')

    const map = L.map(mapElement.current, {
      zoomControl: true,
      scrollWheelZoom: true,
      attributionControl: true,
    })
    const tileConfiguration = getTileConfiguration(layerType)
    const layer = L.tileLayer(tileConfiguration.url, tileConfiguration.options).addTo(map)
    layer.on('tileerror', () => setMapError(t.mapLoadError))
    const routePoints = [origin, destination].filter(validPosition)
    const centerPoint = validPosition(position)
      ? position
      : routePoints[0] || { latitude: 0, longitude: 0 }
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

    let currentMarker = null
    if (validPosition(position)) {
      currentMarker = L.marker([position.latitude, position.longitude], {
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
    return () => {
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
          onChange={(event) => setLayerType(event.target.value)}
        >
          <option value="satellite">{t.mapSatellite}</option>
          <option value="street">{t.mapStreet}</option>
        </select>
      </div>
      {mapError && <p className="parcel-map-error" role="status">{mapError}</p>}
      <div className="parcel-map-canvas" ref={mapElement} role="application" aria-label={t.mapDescription} />
      {editable && <p className="parcel-map-hint">{t.mapEditHint}</p>}
    </div>
  )
}
