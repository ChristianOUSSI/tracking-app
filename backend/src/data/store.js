import { createShipment } from '../models/Shipment.js';
import { createTrackingEvent } from '../models/TrackingEvent.js';

/**
 * In-memory data store with seed data for local development.
 * Swap for a real database (PostgreSQL, etc.) in production.
 */

const shipments = new Map();
const eventsByShipment = new Map();

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

function seed(shipmentInput, eventInputs) {
  const shipment = createShipment(shipmentInput);
  shipments.set(shipment.trackingNumber, shipment);
  eventsByShipment.set(
    shipment.trackingNumber,
    eventInputs.map((event) =>
      createTrackingEvent({ shipmentId: shipment.trackingNumber, ...event })
    )
  );
}

seed(
  {
    trackingNumber: 'DEMO123456789',
    carrier: 'demo',
    currentStatus: 'IN_TRANSIT',
    transportMode: 'air',
    origin: { city: 'Paris', country: 'FR' },
    destination: { city: 'Cotonou', country: 'BJ' },
  },
  [
    {
      timestamp: hoursAgo(72),
      location: { city: 'Paris', country: 'FR' },
      statusDescription: 'Colis pris en charge par le transporteur',
      statusDescriptionEn: 'Parcel accepted by the carrier',
      status: 'INFO_RECEIVED',
    },
    {
      timestamp: hoursAgo(30),
      location: { city: 'Roissy CDG', country: 'FR' },
      statusDescription: 'Départ du centre de tri international',
      statusDescriptionEn: 'Departed the international sorting center',
      status: 'IN_TRANSIT',
    },
    {
      timestamp: hoursAgo(5),
      location: {
        city: 'Dakar',
        country: 'SN',
        latitude: 14.7167,
        longitude: -17.4677,
        precision: 'approximate',
      },
      statusDescription: 'Transit au centre de correspondance régional',
      statusDescriptionEn: 'Transferred at the regional hub',
      status: 'IN_TRANSIT',
    },
  ]
);

seed(
  {
    trackingNumber: 'DEMO987654321',
    carrier: 'demo',
    currentStatus: 'DELIVERED',
    transportMode: 'road',
    origin: { city: 'Lyon', country: 'FR' },
    destination: { city: 'Paris', country: 'FR' },
  },
  [
    {
      timestamp: hoursAgo(168),
      location: { city: 'Lyon', country: 'FR' },
      statusDescription: 'Colis pris en charge par le transporteur',
      statusDescriptionEn: 'Parcel accepted by the carrier',
      status: 'INFO_RECEIVED',
    },
    {
      timestamp: hoursAgo(120),
      location: { city: 'Dijon', country: 'FR' },
      statusDescription: 'En transit vers le centre de distribution régional',
      statusDescriptionEn: 'In transit to the regional distribution center',
      status: 'IN_TRANSIT',
    },
    {
      timestamp: hoursAgo(48),
      location: { city: 'Paris', country: 'FR' },
      statusDescription: 'Arrivée au centre de distribution local',
      statusDescriptionEn: 'Arrived at the local distribution center',
      status: 'IN_TRANSIT',
    },
    {
      timestamp: hoursAgo(24),
      location: { city: 'Paris', country: 'FR' },
      statusDescription: 'En cours de livraison',
      statusDescriptionEn: 'Out for delivery',
      status: 'OUT_FOR_DELIVERY',
    },
    {
      timestamp: hoursAgo(20),
      location: { city: 'Paris', country: 'FR' },
      statusDescription: 'Colis livré au destinataire',
      statusDescriptionEn: 'Parcel delivered to the recipient',
      status: 'DELIVERED',
    },
  ]
);

seed(
  {
    trackingNumber: 'DEMOSEA23456789',
    carrier: 'demo',
    currentStatus: 'IN_TRANSIT',
    transportMode: 'sea',
    origin: { city: 'Shanghai', country: 'CN' },
    destination: { city: 'Rotterdam', country: 'NL' },
  },
  [
    {
      timestamp: hoursAgo(96),
      location: {
        city: 'Shanghai',
        country: 'CN',
        latitude: 31.2304,
        longitude: 121.4737,
        precision: 'approximate',
      },
      statusDescription: 'Conteneur chargé et navire parti du port',
      statusDescriptionEn: 'Container loaded and vessel departed the port',
      status: 'INFO_RECEIVED',
    },
    {
      timestamp: hoursAgo(60),
      location: {
        city: 'Singapore',
        country: 'SG',
        latitude: 1.3521,
        longitude: 103.8198,
        precision: 'approximate',
      },
      statusDescription: 'Passage au terminal de transbordement',
      statusDescriptionEn: 'Called at the transshipment terminal',
      status: 'IN_TRANSIT',
    },
    {
      timestamp: hoursAgo(28),
      location: {
        city: 'Colombo',
        country: 'LK',
        latitude: 6.9271,
        longitude: 79.8612,
        precision: 'approximate',
      },
      statusDescription: 'Transit maritime dans l’océan Indien',
      statusDescriptionEn: 'Sailing through the Indian Ocean',
      status: 'IN_TRANSIT',
    },
    {
      timestamp: hoursAgo(4),
      location: {
        city: 'Port-Saïd',
        country: 'EG',
        latitude: 31.2653,
        longitude: 32.3019,
        precision: 'approximate',
      },
      statusDescription: 'Entrée dans le canal de Suez',
      statusDescriptionEn: 'Entered the Suez Canal',
      status: 'IN_TRANSIT',
    },
  ]
);

seed(
  {
    trackingNumber: 'DEMORAIL3456789',
    carrier: 'demo',
    currentStatus: 'IN_TRANSIT',
    transportMode: 'rail',
    origin: { city: 'Beijing', country: 'CN' },
    destination: { city: 'Paris', country: 'FR' },
  },
  [
    {
      timestamp: hoursAgo(120),
      location: {
        city: 'Beijing',
        country: 'CN',
        latitude: 39.9042,
        longitude: 116.4074,
        precision: 'approximate',
      },
      statusDescription: 'Train de fret parti du terminal ferroviaire',
      statusDescriptionEn: 'Freight train departed the rail terminal',
      status: 'INFO_RECEIVED',
    },
    {
      timestamp: hoursAgo(72),
      location: {
        city: 'Almaty',
        country: 'KZ',
        latitude: 43.2389,
        longitude: 76.8897,
        precision: 'approximate',
      },
      statusDescription: 'Passage au terminal ferroviaire d’Almaty',
      statusDescriptionEn: 'Passed the Almaty rail terminal',
      status: 'IN_TRANSIT',
    },
    {
      timestamp: hoursAgo(36),
      location: {
        city: 'Moscow',
        country: 'RU',
        latitude: 55.7558,
        longitude: 37.6173,
        precision: 'approximate',
      },
      statusDescription: 'Transit ferroviaire en direction de l’Europe',
      statusDescriptionEn: 'Rail transit onward to Europe',
      status: 'IN_TRANSIT',
    },
    {
      timestamp: hoursAgo(3),
      location: {
        city: 'Warsaw',
        country: 'PL',
        latitude: 52.2297,
        longitude: 21.0122,
        precision: 'approximate',
      },
      statusDescription: 'Passage du terminal de Varsovie',
      statusDescriptionEn: 'Passed the Warsaw terminal',
      status: 'IN_TRANSIT',
    },
  ]
);

export function getShipment(trackingNumber) {
  return shipments.get(trackingNumber);
}

export function getEventsForShipment(trackingNumber) {
  const events = eventsByShipment.get(trackingNumber) ?? [];
  return [...events].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
}

export function getShipmentStatusFromEvents(shipment, events) {
  const latestEvent = [...(events || [])]
    .filter((event) => event?.status && Number.isFinite(Date.parse(event.timestamp)))
    .sort((first, second) => Date.parse(second.timestamp) - Date.parse(first.timestamp))[0];
  return latestEvent?.status || shipment?.currentStatus || null;
}

export function listShipments() {
  return [...shipments.values()].map((shipment) => ({
    ...shipment,
    origin: shipment.origin ? { ...shipment.origin } : null,
    destination: shipment.destination ? { ...shipment.destination } : null,
    events: getEventsForShipment(shipment.trackingNumber),
  }));
}

export function updateShipmentStatus(trackingNumber, status, statusDescription) {
  const shipment = shipments.get(trackingNumber);
  if (!shipment) return null;

  const events = eventsByShipment.get(trackingNumber) ?? [];
  events.push(
    createTrackingEvent({
      shipmentId: trackingNumber,
      timestamp: new Date().toISOString(),
      location: null,
      statusDescription,
      status,
    })
  );
  return applyShipmentOverride(trackingNumber, { currentStatus: status, events });
}

export function applyShipmentOverride(trackingNumber, override) {
  const shipment = shipments.get(trackingNumber);
  if (!shipment || !override) return null;
  const events = Array.isArray(override.events)
    ? override.events.map((event) => ({ ...event }))
    : getEventsForShipment(trackingNumber);
  const updated = {
    ...shipment,
    currentStatus: getShipmentStatusFromEvents(
      { ...shipment, currentStatus: override.currentStatus },
      events,
    ),
  };
  shipments.set(trackingNumber, updated);
  eventsByShipment.set(trackingNumber, events);
  return { ...updated, events: getEventsForShipment(trackingNumber) };
}
