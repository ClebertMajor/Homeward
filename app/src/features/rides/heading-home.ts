// Heading home: a rough ETA from where you are to your saved Home, and walking directions.
// The ETA is an estimate the person confirms or changes; nothing here is sent anywhere
// except the chosen time (the server never learns where home is).
import type { TravelMode } from '@/services';

import type { Place, Point } from './links';

/** Straight-line distance in meters (haversine). */
export function distanceM(a: Point, b: Point): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Streets aren't straight lines: +30%. Walking ~4.8 km/h. Rides ~30 km/h around campus,
// plus ~6 minutes for a ride app to pick you up.
const DETOUR = 1.3;
const WALK_M_PER_MIN = 80;
const DRIVE_M_PER_MIN = 500;
const PICKUP_MIN = 6;

/** Minutes until home, rounded up to 5 (min 5, max 180). Null without a start or a Home. */
export function estimateMinutes(from: Point | null, home: Point | null, travel: TravelMode): number | null {
  if (!from || !home) return null;
  const meters = distanceM(from, home) * DETOUR;
  const raw = travel === 'walk' ? meters / WALK_M_PER_MIN : PICKUP_MIN + meters / DRIVE_M_PER_MIN;
  return Math.min(180, Math.max(5, Math.ceil(raw / 5) * 5));
}

/** The ETA choices to offer: the estimate first (if any), then common round numbers. */
export function etaChoices(estimate: number | null): number[] {
  const base = [15, 30, 45, 60];
  return estimate === null ? base : [estimate, ...base.filter((m) => m !== estimate)];
}

/**
 * Apple Maps walking directions from where you are to Home.
 * iOS 18.4+: unified Maps URLs (developer.apple.com/documentation/mapkit/unified-map-urls):
 *   https://maps.apple.com/directions?destination=LAT,LNG&mode=walking
 * Earlier iOS 18: the older Map Links format (?daddr=LAT,LNG&dirflg=w).
 */
export function walkingDirectionsUrl(home: Place, iosVersion: string | number): string {
  const dest = `${home.latitude.toFixed(6)},${home.longitude.toFixed(6)}`;
  const [major = 0, minor = 0] = String(iosVersion).split('.').map((n) => Number(n) || 0);
  const unified = major > 18 || (major === 18 && minor >= 4);
  return unified
    ? `https://maps.apple.com/directions?destination=${dest}&mode=walking`
    : `https://maps.apple.com/?daddr=${dest}&dirflg=w`;
}

export function travelLabel(travel: TravelMode): string {
  switch (travel) {
    case 'walk':
      return 'Walking';
    case 'uber':
      return 'Uber';
    case 'lyft':
      return 'Lyft';
    case 'ride':
      return 'Getting a ride';
  }
}
