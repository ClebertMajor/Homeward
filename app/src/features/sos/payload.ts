// What an SOS carries from this phone: location and battery. Every call here is best
// effort and fast: an SOS never waits on GPS. It's sent with the last known position
// (if any), then updated with a fresh one.
import * as Battery from 'expo-battery';
import * as Location from 'expo-location';

import type { LocationFix } from '@/services';

function toFix(loc: Location.LocationObject | null): LocationFix | null {
  if (!loc) return null;
  const { latitude, longitude, accuracy } = loc.coords;
  if (accuracy === null || accuracy === undefined) return null;
  return { latitude, longitude, accuracyM: accuracy, recordedAt: new Date(loc.timestamp) };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

/** Only if location is already allowed: an SOS never stops to show a permission prompt. */
async function allowed(): Promise<boolean> {
  try {
    return (await Location.getForegroundPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/** The phone's last known position from the past 10 minutes (instant). */
export async function quickFix(): Promise<LocationFix | null> {
  try {
    if (!(await allowed())) return null;
    return toFix(await withTimeout(Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 }), 1_500));
  } catch {
    return null;
  }
}

/** A fresh position, or null after `timeoutMs` (indoors, no signal). */
export async function freshFix(timeoutMs = 15_000): Promise<LocationFix | null> {
  try {
    if (!(await allowed())) return null;
    return toFix(
      await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), timeoutMs),
    );
  } catch {
    return null;
  }
}

/** 0-1, or null if the phone won't say (simulator, web preview). */
export async function batteryLevel(): Promise<number | null> {
  try {
    const level = await withTimeout(Battery.getBatteryLevelAsync(), 1_000);
    return level !== null && level >= 0 && level <= 1 ? level : null;
  } catch {
    return null;
  }
}
