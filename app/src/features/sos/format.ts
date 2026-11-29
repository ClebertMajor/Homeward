// SOS wording. Casual and clear; never promises protection (the app doesn't replace 911).
import type { SosAlert, SosReply } from '@/services';

/**
 * Reply buttons on someone else's SOS. "Called 911" is no longer offered (the red Call 911
 * button is right below), but older replies still show up in the list.
 */
export const REPLIES: readonly SosReply[] = ['on_my_way', 'calling'];

/** Button text for a reply. */
export function replyButtonLabel(reply: SosReply): string {
  switch (reply) {
    case 'on_my_way':
      return 'On my way';
    case 'calling':
      return 'Calling them';
    case 'called_911':
      return 'Called 911';
  }
}

/** "Ana is on the way" (you = the person reading it; for the sender, "calling you"). */
export function replyLine(name: string, reply: SosReply, aboutYou: boolean): string {
  // "You are", not "You is".
  const is = name === 'You' ? 'are' : 'is';
  switch (reply) {
    case 'on_my_way':
      return `${name} ${is} on the way`;
    case 'calling':
      return aboutYou ? `${name} ${is} calling you` : `${name} ${is} calling them`;
    case 'called_911':
      return `${name} called 911`;
  }
}

export function batteryLabel(level: number | null): string | null {
  if (level === null) return null;
  return `Battery ${Math.round(level * 100)}%`;
}

/** Heading once it's over. */
export function endedTitle(sos: SosAlert, isMine: boolean): string {
  switch (sos.status) {
    case 'false_alarm':
      return isMine ? 'You marked it a false alarm' : `${sos.displayName}’s SOS was a false alarm`;
    case 'resolved':
      return isMine ? 'Your SOS is resolved' : `${sos.displayName} is safe`;
    default:
      return isMine ? 'Your SOS is closed' : `${sos.displayName}’s SOS is closed`;
  }
}

/** The data on a tapped notification, if it's about an SOS. */
export function sosIdFromData(data: unknown): string | null {
  if (typeof data !== 'object' || data === null || !('sosId' in data)) return null;
  const value = (data as { sosId?: unknown }).sosId;
  return typeof value === 'string' ? value : null;
}

export type SosAlarmInfo = { sosId: string; title: string; body: string | null };

/** An incoming push that should sound the in-app alarm: a new SOS or its repeat. */
export function sosAlarmFrom(content: { title?: string | null; body?: string | null; data?: unknown }): SosAlarmInfo | null {
  const data = content.data;
  if (typeof data !== 'object' || data === null || !('kind' in data)) return null;
  const kind = (data as { kind?: unknown }).kind;
  if (kind !== 'sos' && kind !== 'sos_repeat') return null;
  const sosId = sosIdFromData(data);
  if (!sosId) return null;
  return { sosId, title: content.title || 'SOS', body: content.body || null };
}

/** Turns a +1 phone number into something tappable. */
export function telUrl(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

/**
 * Directions to a spot in Apple Maps (opens the Maps app on iPhone). Travel mode is left to
 * Maps so it uses whatever you usually pick.
 */
export function directionsUrl(latitude: number, longitude: number): string {
  return `https://maps.apple.com/?daddr=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
}
