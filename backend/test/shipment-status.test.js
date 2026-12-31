import assert from 'node:assert/strict';
import test from 'node:test';
import { getShipmentStatusFromEvents } from '../src/data/store.js';

test('uses the status of the latest dated tracking event as the current status', () => {
  const status = getShipmentStatusFromEvents(
    { currentStatus: 'IN_TRANSIT' },
    [
      { status: 'DELIVERED', timestamp: '2026-08-15T10:00:00Z' },
      { status: 'IN_TRANSIT', timestamp: '2026-08-13T10:00:00Z' },
    ],
  );
  assert.equal(status, 'DELIVERED');
});

test('falls back to the shipment status when events have no usable status', () => {
  const status = getShipmentStatusFromEvents(
    { currentStatus: 'IN_TRANSIT' },
    [{ status: null, timestamp: 'not-a-date' }],
  );
  assert.equal(status, 'IN_TRANSIT');
});
