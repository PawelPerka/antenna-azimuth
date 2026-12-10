import type { LatLon } from './types';

export type LocationErrorKind = 'unsupported' | 'denied' | 'unavailable' | 'timeout';

export class LocationError extends Error {
  constructor(public readonly kind: LocationErrorKind, message: string) {
    super(message);
    this.name = 'LocationError';
  }
}

const MESSAGES: Record<LocationErrorKind, string> = {
  unsupported: 'This browser does not support geolocation.',
  denied: 'Location access was denied.',
  unavailable: 'Your location could not be determined.',
  timeout: 'Getting your location took too long.',
};

/** Ask the browser for the current position once. */
export function requestGeolocation(timeoutMs = 10_000): Promise<LatLon> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new LocationError('unsupported', MESSAGES.unsupported));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => {
        const kind: LocationErrorKind =
          err.code === err.PERMISSION_DENIED
            ? 'denied'
            : err.code === err.TIMEOUT
              ? 'timeout'
              : 'unavailable';
        reject(new LocationError(kind, MESSAGES[kind]));
      },
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}
