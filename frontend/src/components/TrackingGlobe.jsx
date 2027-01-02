import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import { formatPlace } from '../utils/formatPlace.js'
import { COUNTRY_GLOBE_POINTS, resolveGlobeLocation } from '../utils/resolveGlobeLocation.js'
import { useLocale } from '../localeContext.js'
import './TrackingGlobe.css'

const ParcelMap = lazy(() => import('./ParcelMap.jsx'))

const CENTER = 240
const RADIUS = 194
const ROUTE_COLORS = ['#365b49', '#a3543b', '#55728d', '#b27c45']
const EMPTY_EVENTS = []

function radians(degrees) {
  return (degrees * Math.PI) / 180
}

function normalizeLongitude(longitude) {
  return ((longitude + 180) % 360 + 360) % 360 - 180
}

function project(point, rotation) {
  const latitude = radians(point.latitude)
  const longitude = radians(normalizeLongitude(point.longitude - rotation))
  const depth = Math.cos(latitude) * Math.cos(longitude)
  return {
    x: CENTER + RADIUS * Math.cos(latitude) * Math.sin(longitude),
    y: CENTER - RADIUS * Math.sin(latitude),
    visible: depth >= 0,
  }
}

function parallelPath(latitude) {
  const points = []
  for (let longitude = -90; longitude <= 90; longitude += 3) {
    const parallel = radians(latitude)
    const meridian = radians(longitude)
    const x = CENTER + RADIUS * Math.cos(parallel) * Math.sin(meridian)
    const y = CENTER - RADIUS * Math.sin(parallel)
    points.push(`${points.length ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`)
  }
  return points.join(' ')
}

function meridianPath(longitude, rotation) {
  const relativeLongitude = radians(normalizeLongitude(longitude - rotation))
  if (Math.cos(relativeLongitude) < 0) return ''

  const points = []
  for (let latitude = -87; latitude <= 87; latitude += 3) {
    const parallel = radians(latitude)
    const x = CENTER + RADIUS * Math.cos(parallel) * Math.sin(relativeLongitude)
    const y = CENTER - RADIUS * Math.sin(parallel)
    points.push(`${points.length ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`)
  }
  return points.join(' ')
}

function toVector(point) {
  const latitude = radians(point.latitude)
  const longitude = radians(point.longitude)
  return [
    Math.cos(latitude) * Math.cos(longitude),
    Math.cos(latitude) * Math.sin(longitude),
    Math.sin(latitude),
  ]
}

function routePath(origin, destination, rotation) {
  if (!origin || !destination) return ''

  const first = toVector(origin)
  const last = toVector(destination)
  const dot = Math.max(-1, Math.min(1, first[0] * last[0] + first[1] * last[1] + first[2] * last[2]))
  const angle = Math.acos(dot)
  const points = []
  let segment = []
  const steps = 64

  for (let index = 0; index <= steps; index += 1) {
    const fraction = index / steps
    let vector
    if (angle < 0.00001) {
      vector = first
    } else {
      const divisor = Math.sin(angle)
      const startWeight = Math.sin((1 - fraction) * angle) / divisor
      const endWeight = Math.sin(fraction * angle) / divisor
      vector = first.map((value, axis) => value * startWeight + last[axis] * endWeight)
    }

    const point = {
      latitude: (Math.asin(vector[2]) * 180) / Math.PI,
      longitude: (Math.atan2(vector[1], vector[0]) * 180) / Math.PI,
    }
    const projected = project(point, rotation)
    if (projected.visible) {
      segment.push(`${segment.length ? 'L' : 'M'}${projected.x.toFixed(2)},${projected.y.toFixed(2)}`)
    } else if (segment.length) {
      points.push(segment.join(' '))
      segment = []
    }
  }

  if (segment.length) points.push(segment.join(' '))
  return points.join(' ')
}

function routePathThrough(points, rotation) {
  if (points.length < 2) return ''
  return points
    .slice(1)
    .map((point, index) => routePath(points[index], point, rotation))
    .filter(Boolean)
    .join(' ')
}

function getCenterLongitude(origin, destination) {
  if (!origin || !destination) return 0
  const difference = normalizeLongitude(destination.longitude - origin.longitude)
  return normalizeLongitude(origin.longitude + difference / 2)
}

function getFleetCenterLongitude(points) {
  if (!points.length) return 0
  const longitudeVectors = points.map((point) => radians(point.longitude))
  const x = longitudeVectors.reduce((sum, longitude) => sum + Math.cos(longitude), 0)
  const y = longitudeVectors.reduce((sum, longitude) => sum + Math.sin(longitude), 0)
  return normalizeLongitude((Math.atan2(y, x) * 180) / Math.PI)
}

function getLatestEvent(events) {
  return [...events]
    .filter((event) => Number.isFinite(Date.parse(event?.timestamp)))
    .sort((first, second) => Date.parse(second.timestamp) - Date.parse(first.timestamp))[0]
}

export default function TrackingGlobe({
  origin,
  destination,
  currentPosition,
  routeEvents = EMPTY_EVENTS,
  shipments,
  className = '',
  showControls = false,
  editable = false,
  onPositionChange,
}) {
  const { t, language } = useLocale()
  const id = useId().replace(/:/g, '')
  const originPoint = useMemo(() => resolveGlobeLocation(origin), [origin])
  const destinationPoint = useMemo(() => resolveGlobeLocation(destination), [destination])
  const currentPoint = useMemo(() => {
    const resolved = resolveGlobeLocation(currentPosition)
    return resolved ? { ...resolved, precision: currentPosition?.precision || resolved.precision } : null
  }, [currentPosition])
  const isFleet = Array.isArray(shipments)
  const globeShipments = useMemo(() => {
    const records = isFleet
      ? shipments.map((record) => ({
          shipment: record.shipment || record,
          events: Array.isArray(record.events) ? record.events : [],
        }))
      : [{
          shipment: { origin, destination, currentPosition },
          events: Array.isArray(routeEvents) ? routeEvents : [],
        }]

    return records.map(({ shipment, events }) => {
      const sortedEvents = [...events]
        .filter((event) => Number.isFinite(Date.parse(event?.timestamp)))
        .sort((first, second) => Date.parse(first.timestamp) - Date.parse(second.timestamp))
      const latestEvent = getLatestEvent(sortedEvents)
      const shipmentOrigin = resolveGlobeLocation(shipment.origin)
      const shipmentDestination = resolveGlobeLocation(shipment.destination)
      const position = shipment.currentPosition || latestEvent?.location
      const shipmentPosition = resolveGlobeLocation(position)
      const routePoints = [
        shipmentOrigin,
        ...sortedEvents.map((event) => resolveGlobeLocation(event.location)).filter(Boolean),
        shipmentDestination,
      ].filter(Boolean)
      return {
        trackingNumber: shipment.trackingNumber || '',
        origin: shipment.origin,
        destination: shipment.destination,
        currentPosition: position,
        originPoint: shipmentOrigin,
        destinationPoint: shipmentDestination,
        currentPoint: shipmentPosition
          ? { ...shipmentPosition, precision: position?.precision || shipmentPosition.precision }
          : null,
        routePoints,
      }
    })
  }, [currentPosition, destination, isFleet, origin, routeEvents, shipments])
  const routeCenter = isFleet
    ? getFleetCenterLongitude(globeShipments.flatMap((shipment) => shipment.routePoints))
    : getCenterLongitude(originPoint, destinationPoint)
  const [rotationOffset, setRotationOffset] = useState(0)
  const [paused, setPaused] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [viewMode, setViewMode] = useState('globe')
  const [mapLayerType, setMapLayerType] = useState('satellite')
  const dragStart = useRef(null)
  const locationDrag = useRef(false)
  const svgRef = useRef(null)
  const rotation = normalizeLongitude(routeCenter + rotationOffset)
  const svgLabel = isFleet
    ? `${t.demoFleetMapLabel}: ${globeShipments.length}`
    : origin && destination
      ? `${t.globeRouteHeading}: ${formatPlace(origin, language)} → ${formatPlace(destination, language)}`
      : t.globeCaption

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updatePreference = () => setReducedMotion(mediaQuery.matches)
    updatePreference()
    mediaQuery.addEventListener('change', updatePreference)
    return () => mediaQuery.removeEventListener('change', updatePreference)
  }, [])

  useEffect(() => {
    if (paused || reducedMotion || dragging || editable || isFleet || viewMode !== 'globe') return undefined

    let animationFrame
    let lastUpdate = 0
    const rotate = (timestamp) => {
      if (timestamp - lastUpdate >= 50) {
        setRotationOffset((current) => normalizeLongitude(current + 0.12))
        lastUpdate = timestamp
      }
      animationFrame = window.requestAnimationFrame(rotate)
    }
    animationFrame = window.requestAnimationFrame(rotate)
    return () => window.cancelAnimationFrame(animationFrame)
  }, [paused, reducedMotion, dragging, editable, isFleet, viewMode])

  function startGlobeDrag(event) {
    if (!showControls || editable || event.button !== 0) return
    dragStart.current = { x: event.clientX, rotationOffset }
    setDragging(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveGlobe(event) {
    if (locationDrag.current) {
      updateLocationFromPointer(event)
      return
    }
    if (!dragStart.current) return
    const distance = event.clientX - dragStart.current.x
    setRotationOffset(normalizeLongitude(dragStart.current.rotationOffset - distance * 0.45))
  }

  function stopGlobeDrag(event) {
    if (locationDrag.current) {
      locationDrag.current = false
      if (svgRef.current?.hasPointerCapture(event.pointerId)) {
        svgRef.current.releasePointerCapture(event.pointerId)
      }
      return
    }
    if (!dragStart.current) return
    dragStart.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function updateLocationFromPointer(event) {
    const svg = svgRef.current
    const transform = svg?.getScreenCTM()
    if (!svg || !transform || !onPositionChange) return
    const point = svg.createSVGPoint()
    point.x = event.clientX
    point.y = event.clientY
    const local = point.matrixTransform(transform.inverse())
    const centeredX = (local.x - CENTER * (1 - zoom)) / zoom
    const centeredY = (local.y - CENTER * (1 - zoom)) / zoom
    let x = (centeredX - CENTER) / RADIUS
    let y = (CENTER - centeredY) / RADIUS
    const distance = Math.sqrt(x * x + y * y)
    if (distance > 0.995) {
      x = (x / distance) * 0.995
      y = (y / distance) * 0.995
    }
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y))
    const latitude = (Math.asin(y) * 180) / Math.PI
    const longitude = normalizeLongitude((Math.atan2(x, z) * 180) / Math.PI + rotation)
    onPositionChange({ latitude, longitude, precision: 'approximate' })
  }

  function startLocationDrag(event) {
    if (!editable || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    locationDrag.current = true
    svgRef.current?.setPointerCapture(event.pointerId)
    updateLocationFromPointer(event)
  }

  function changeZoom(amount) {
    setZoom((current) => Math.max(0.82, Math.min(1.7, Number((current + amount).toFixed(2)))))
  }

  function zoomWithWheel(event) {
    if (!showControls) return
    event.preventDefault()
    changeZoom(event.deltaY < 0 ? 0.08 : -0.08)
  }

  return (
    <figure className={`tracking-globe ${className}`}>
      {showControls && (
        <div className="tracking-globe-view-toggle" role="group" aria-label={t.mapViewOptions}>
          <button type="button" aria-pressed={viewMode === 'globe'} onClick={() => setViewMode('globe')}>
            {t.globeView}
          </button>
          <button type="button" aria-pressed={viewMode === 'map'} onClick={() => setViewMode('map')}>
            {t.mapView}
          </button>
        </div>
      )}
      {viewMode === 'map' && showControls ? (
        <Suspense fallback={<div className="parcel-map-loading" role="status">{t.mapLoading}</div>}>
          <ParcelMap
            origin={originPoint}
            destination={destinationPoint}
            position={currentPoint}
            routePoints={isFleet ? undefined : globeShipments[0]?.routePoints}
            shipments={isFleet ? globeShipments : undefined}
            layerType={mapLayerType}
            onLayerTypeChange={setMapLayerType}
            editable={editable}
            onPositionChange={onPositionChange}
          />
        </Suspense>
      ) : (
        <svg
          ref={svgRef}
          className="tracking-globe-surface"
          viewBox="0 0 480 480"
          role="img"
          aria-label={svgLabel}
          onPointerDown={startGlobeDrag}
          onPointerMove={moveGlobe}
          onPointerUp={stopGlobeDrag}
          onPointerCancel={stopGlobeDrag}
          onWheel={zoomWithWheel}
          style={{ cursor: editable ? 'default' : showControls ? (dragging ? 'grabbing' : 'grab') : undefined }}
        >
          <defs>
            <clipPath id={`globe-clip-${id}`}>
              <circle cx={CENTER} cy={CENTER} r={RADIUS} />
            </clipPath>
          </defs>
          <circle className="globe-ocean" cx={CENTER} cy={CENTER} r={RADIUS + 4} />
          <circle className="globe-rim" cx={CENTER} cy={CENTER} r={RADIUS + 4} />
          <g clipPath={`url(#globe-clip-${id})`}>
            <g transform={`translate(${CENTER * (1 - zoom)} ${CENTER * (1 - zoom)}) scale(${zoom})`}>
              <circle className="globe-sphere" cx={CENTER} cy={CENTER} r={RADIUS} />
              <ellipse className="globe-light" cx="184" cy="169" rx="120" ry="70" />
              <path
                className="globe-shade"
                d="M335 49a194 194 0 0 1 0 382c56-39 92-105 92-191s-36-152-92-191Z"
              />
              <g className="globe-graticule">
                {[-60, -30, 0, 30, 60].map((latitude) => (
                  <path d={parallelPath(latitude)} key={`parallel-${latitude}`} />
                ))}
                {Array.from({ length: 12 }, (_, index) => index * 30).map((longitude) => {
                  const path = meridianPath(longitude, rotation)
                  return path ? <path d={path} key={`meridian-${longitude}`} /> : null
                })}
              </g>
              <g className="globe-country-points">
                {COUNTRY_GLOBE_POINTS.map((point) => {
                  const projected = project(point, rotation)
                  return projected.visible ? (
                    <circle cx={projected.x} cy={projected.y} r="2.1" key={point.code} />
                  ) : null
                })}
              </g>
              {globeShipments.map((shipment, index) => {
                const color = ROUTE_COLORS[index % ROUTE_COLORS.length]
                const route = routePathThrough(shipment.routePoints, rotation)
                const shipmentOrigin = shipment.originPoint
                  ? project(shipment.originPoint, rotation)
                  : null
                const shipmentDestination = shipment.destinationPoint
                  ? project(shipment.destinationPoint, rotation)
                  : null
                const shipmentPosition = shipment.currentPoint
                  ? project(shipment.currentPoint, rotation)
                  : null

                return (
                  <g
                    className="globe-fleet-route"
                    key={shipment.trackingNumber || `route-${index}`}
                    style={{ '--route-color': color }}
                  >
                    {route && <path className="globe-route-path" d={route} />}
                    {shipmentOrigin?.visible && (
                      <g className="globe-origin-marker">
                        <circle cx={shipmentOrigin.x} cy={shipmentOrigin.y} r="9" />
                        <circle cx={shipmentOrigin.x} cy={shipmentOrigin.y} r="3.5" />
                      </g>
                    )}
                    {shipmentDestination?.visible && (
                      <g className="globe-destination-marker">
                        <circle cx={shipmentDestination.x} cy={shipmentDestination.y} r="10" />
                        <circle cx={shipmentDestination.x} cy={shipmentDestination.y} r="4" />
                      </g>
                    )}
                    {shipmentPosition?.visible && (
                      <g
                        className={`globe-parcel-marker${editable ? ' globe-parcel-marker-editable' : ''}`}
                        onPointerDown={startLocationDrag}
                        aria-label={t.parcelPosition}
                      >
                        <circle cx={shipmentPosition.x} cy={shipmentPosition.y} r="12" />
                        <path d={`M${shipmentPosition.x - 4} ${shipmentPosition.y - 4}h8v8h-8z`} />
                      </g>
                    )}
                  </g>
                )
              })}
            </g>
          </g>
        </svg>
      )}
      {showControls && (
        <figcaption className="tracking-globe-caption">
          <div className="tracking-globe-legend">
            {isFleet && (
              <span>
                <i className="globe-legend-fleet" aria-hidden="true" />
                <span>{t.demoFleetMapLabel}: {globeShipments.length}</span>
              </span>
            )}
            {!isFleet && origin && (
              <span>
                <i className="globe-legend-origin" aria-hidden="true" />
                <span>{t.origin}: {formatPlace(origin, language)}</span>
              </span>
            )}
            {!isFleet && destination && (
              <span>
                <i className="globe-legend-destination" aria-hidden="true" />
                <span>{t.destination}: {formatPlace(destination, language)}</span>
              </span>
            )}
            {!isFleet && currentPoint && (
              <span>
                <i className="globe-legend-parcel" aria-hidden="true" />
                <span>{t.parcelPosition}: {currentPoint.precision === 'approximate' ? t.globePositionApproximate : t.globePositionEstimated}</span>
              </span>
            )}
          </div>
          {viewMode === 'globe' && (
            <div className="tracking-globe-controls">
              <span>{editable ? t.mapEditHint : t.globeDragHint}</span>
              <button type="button" aria-label={t.globeZoomOut} onClick={() => changeZoom(-0.1)} disabled={zoom <= 0.82}>−</button>
              <span aria-live="polite">{Math.round(zoom * 100)}%</span>
              <button type="button" aria-label={t.globeZoomIn} onClick={() => changeZoom(0.1)} disabled={zoom >= 1.7}>+</button>
              <button
                type="button"
                aria-label={t.globeTurnWest}
                onClick={() => setRotationOffset((current) => normalizeLongitude(current - 18))}
              >
                ←
              </button>
              <button
                type="button"
                aria-label={t.globeTurnEast}
                onClick={() => setRotationOffset((current) => normalizeLongitude(current + 18))}
              >
                →
              </button>
              {!isFleet && (originPoint?.precision === 'country' || destinationPoint?.precision === 'country' ||
                currentPoint?.precision === 'approximate') ? (
                  <span>{t.globePositionApproximate}</span>
                ) : null}
              {!isFleet && (!originPoint || !destinationPoint) && <span>{t.globePositionUnavailable}</span>}
              {reducedMotion ? (
                <span>{t.globeMotionReduced}</span>
              ) : (
                <button
                  type="button"
                  disabled={dragging}
                  aria-pressed={paused}
                  onClick={() => setPaused((current) => !current)}
                >
                  {paused ? t.globeResume : t.globePause}
                </button>
              )}
            </div>
          )}
        </figcaption>
      )}
    </figure>
  )
}
