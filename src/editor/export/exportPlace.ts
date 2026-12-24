import type { Facts } from '#lib/telemetry/diagnosedError.ts';

// Where an export was when it threw, kept beside the error so its class, name and message stay as they are.
const places = new WeakMap<object, Facts>();

/** Adds what this layer knows; a deeper layer's fact wins. */
export function notePlace(error: unknown, facts: Facts): void {
  if (typeof error === 'object' && error !== null) places.set(error, { ...facts, ...places.get(error) });
}

export const placeOf = (error: unknown): Facts => (typeof error === 'object' && error !== null && places.get(error)) || {};
