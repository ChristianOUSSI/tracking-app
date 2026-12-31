import { MockCarrierAdapter } from './MockCarrierAdapter.js';

/**
 * Carrier registry: single entry point used by the API layer.
 *
 * To integrate a real carrier, implement a CarrierAdapter subclass
 * (see MockCarrierAdapter) and add an instance to the list below.
 * Adapters are tried in order; the first one whose `matches()` returns
 * true for the tracking number handles the request.
 */
const adapters = [new MockCarrierAdapter()];
const disabledCodes = new Set();

export function registerAdapter(adapter) {
  adapters.push(adapter);
}

export function getAdapterForTrackingNumber(trackingNumber) {
  return adapters.find((adapter) => !disabledCodes.has(adapter.code) && adapter.matches(trackingNumber)) ?? null;
}

export function getAdapterByCode(code) {
  return adapters.find((adapter) => adapter.code === code) ?? null;
}

export function listCarriers() {
  return listAllCarriers().filter((carrier) => carrier.enabled);
}

export function listAllCarriers() {
  return adapters.map((adapter) => ({
    code: adapter.code,
    name: adapter.name,
    enabled: !disabledCodes.has(adapter.code),
  }));
}

export function setCarrierEnabled(code, enabled) {
  if (!adapters.some((adapter) => adapter.code === code)) return false;
  if (enabled) disabledCodes.delete(code);
  else disabledCodes.add(code);
  return true;
}
