import type { LocationFix, SessionParticipant } from '@/services/api';

import {
  formatAge,
  isStale,
  regionFor,
  SEND_INTERVAL_MS,
  sharingLabel,
  shouldSend,
  viewers,
  whoCanSeeYou,
} from '../sharing';

const now = new Date('2026-11-14T02:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const fix = (recordedAt: Date, accuracyM = 15): LocationFix => ({
  latitude: 30.41,
  longitude: -91.18,
  accuracyM,
  recordedAt,
});

describe('shouldSend', () => {
  it('sends the first fix right away', () => {
    expect(shouldSend(fix(ago(1_000)), null, now, false)).toBe(true);
  });

  it('does nothing without a fix', () => {
    expect(shouldSend(null, null, now, false)).toBe(false);
  });

  it('waits for the send interval', () => {
    const last = { recordedAt: ago(20_000), sentAt: ago(20_000) };
    expect(shouldSend(fix(ago(1_000)), last, now, false)).toBe(false);
    const later = { recordedAt: ago(SEND_INTERVAL_MS.normal), sentAt: ago(SEND_INTERVAL_MS.normal) };
    expect(shouldSend(fix(ago(1_000)), later, now, false)).toBe(true);
  });

  it('sends half as often in Low Power Mode', () => {
    const last = { recordedAt: ago(45_000), sentAt: ago(45_000) };
    expect(shouldSend(fix(ago(1_000)), last, now, false)).toBe(true);
    expect(shouldSend(fix(ago(1_000)), last, now, true)).toBe(false);
  });

  it('never resends the same or an older fix', () => {
    const last = { recordedAt: ago(1_000), sentAt: ago(120_000) };
    expect(shouldSend(fix(ago(1_000)), last, now, false)).toBe(false);
    expect(shouldSend(fix(ago(5_000)), last, now, false)).toBe(false);
  });

  it('skips fixes the server would reject as too old', () => {
    expect(shouldSend(fix(ago(15 * 60_000)), null, now, false)).toBe(false);
  });

  it('skips very rough readings', () => {
    expect(shouldSend(fix(ago(1_000), 5_000), null, now, false)).toBe(false);
  });
});

describe('formatAge and isStale', () => {
  it('formats ages', () => {
    expect(formatAge(ago(10_000), now)).toBe('just now');
    expect(formatAge(ago(4 * 60_000), now)).toBe('4 min ago');
    expect(formatAge(ago(61 * 60_000), now)).toBe('1 hr ago');
    expect(formatAge(new Date(now.getTime() + 30_000), now)).toBe('just now');
  });

  it('marks points older than 10 minutes as stale', () => {
    expect(isStale(ago(9 * 60_000), now)).toBe(false);
    expect(isStale(ago(11 * 60_000), now)).toBe(true);
  });
});

describe('who can see you', () => {
  const p = (userId: string, displayName: string): SessionParticipant => ({
    userId,
    displayName,
    joinedAt: now.toISOString(),
    role: 'member',
    locationSharing: 'off',
    headingHome: null,
    checkIn: { enabled: true, dueAt: null, lastCheckedInAt: null, snoozeUsed: false, stage: 0 },
  });

  it('is everyone else in tonight, not you', () => {
    expect(viewers([p('me', 'Me'), p('a', 'Sam')], 'me').map((v) => v.displayName)).toEqual(['Sam']);
  });

  it('names people in plain words', () => {
    expect(whoCanSeeYou([])).toMatch(/nobody can see you/);
    expect(whoCanSeeYou(['Sam'])).toBe('Sam can see where you are.');
    expect(whoCanSeeYou(['Sam', 'Alex'])).toBe('Sam and Alex can see where you are.');
    expect(whoCanSeeYou(['Sam', 'Alex', 'Jo'])).toBe('Sam, Alex and 1 other can see where you are.');
    expect(whoCanSeeYou(['Sam', 'Alex', 'Jo', 'Kim'])).toBe('Sam, Alex and 2 others can see where you are.');
  });

  it('labels sharing states', () => {
    expect(sharingLabel('sharing')).toBe('Sharing location');
    expect(sharingLabel('paused')).toBe('Paused sharing');
    expect(sharingLabel('off')).toBe('Not sharing');
  });
});

describe('regionFor', () => {
  it('is null with no points', () => {
    expect(regionFor([])).toBeNull();
  });

  it('centers on the points and keeps a minimum zoom', () => {
    const r = regionFor([{ latitude: 30.41, longitude: -91.18 }]);
    expect(r).toEqual({ latitude: 30.41, longitude: -91.18, latitudeDelta: 0.006, longitudeDelta: 0.006 });
  });

  it('fits spread-out points with padding', () => {
    const r = regionFor([
      { latitude: 30.4, longitude: -91.2 },
      { latitude: 30.5, longitude: -91.1 },
    ]);
    expect(r?.latitude).toBeCloseTo(30.45);
    expect(r?.longitude).toBeCloseTo(-91.15);
    expect(r?.latitudeDelta).toBeCloseTo(0.15);
  });
});
