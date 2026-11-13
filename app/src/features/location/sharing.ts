// Pure helpers for location sharing (unit tested). No device APIs here.
import type { LocationFix, LocationSharingState, SessionParticipant } from '@/services/api';

/** How often a new point is sent while sharing. Low Power Mode halves the rate. */
export const SEND_INTERVAL_MS = { normal: 30_000, lowPower: 60_000 } as const;

/** How often the session screen re-reads the group's points and sharing states. */
export const REFRESH_INTERVAL_MS = 20_000;

/** A point older than this is shown as out of date. */
export const STALE_AFTER_MS = 10 * 60_000;

/** The server rejects points older than 15 minutes; don't bother sending them. */
const MAX_SEND_AGE_MS = 14 * 60_000;

/** Readings worse than this (in meters) are too rough to be useful on a map. */
export const MAX_USEFUL_ACCURACY_M = 2_000;

export type LastSent = { recordedAt: Date; sentAt: Date };

export function sendIntervalMs(lowPowerMode: boolean): number {
  return lowPowerMode ? SEND_INTERVAL_MS.lowPower : SEND_INTERVAL_MS.normal;
}

/**
 * Send a fix only if it's newer than the last one sent, not too old for the server,
 * accurate enough, and the send interval has passed.
 */
export function shouldSend(
  fix: LocationFix | null,
  last: LastSent | null,
  now: Date,
  lowPowerMode: boolean,
): fix is LocationFix {
  if (!fix) return false;
  if (fix.accuracyM > MAX_USEFUL_ACCURACY_M) return false;
  if (now.getTime() - fix.recordedAt.getTime() > MAX_SEND_AGE_MS) return false;
  if (!last) return true;
  if (fix.recordedAt.getTime() <= last.recordedAt.getTime()) return false;
  return now.getTime() - last.sentAt.getTime() >= sendIntervalMs(lowPowerMode);
}

/** "just now", "4 min ago", "1 hr ago", "2 hr ago". */
export function formatAge(recordedAt: Date | string, now: Date = new Date()): string {
  const ms = Math.max(0, now.getTime() - new Date(recordedAt).getTime());
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} hr ago`;
}

export function isStale(recordedAt: Date | string, now: Date = new Date()): boolean {
  return now.getTime() - new Date(recordedAt).getTime() > STALE_AFTER_MS;
}

export function sharingLabel(state: LocationSharingState): string {
  switch (state) {
    case 'sharing':
      return 'Sharing location';
    case 'paused':
      return 'Paused sharing';
    default:
      return 'Not sharing';
  }
}

/** People who can see your location right now: everyone else who's in tonight. */
export function viewers(participants: SessionParticipant[], myUserId: string): SessionParticipant[] {
  return participants.filter((p) => p.userId !== myUserId);
}

/** "Nobody else is in yet", "Sam can see you", "Sam and Alex can see you", "Sam, Alex and 2 others can see you". */
export function whoCanSeeYou(names: string[]): string {
  if (names.length === 0) return 'Nobody else is in tonight yet, so nobody can see you.';
  if (names.length === 1) return `${names[0]} can see where you are.`;
  if (names.length === 2) return `${names[0]} and ${names[1]} can see where you are.`;
  const rest = names.length - 2;
  return `${names[0]}, ${names[1]} and ${rest} ${rest === 1 ? 'other' : 'others'} can see where you are.`;
}

export type Region = { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };

/** About a few city blocks: the closest the map zooms when people are bunched up. */
const MIN_DELTA = 0.006;

/** A map region that fits every point with some padding. Null if there are no points. */
export function regionFor(points: { latitude: number; longitude: number }[]): Region | null {
  if (points.length === 0) return null;
  const lats = points.map((p) => p.latitude);
  const lngs = points.map((p) => p.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * 1.5, MIN_DELTA),
    longitudeDelta: Math.max((maxLng - minLng) * 1.5, MIN_DELTA),
  };
}
