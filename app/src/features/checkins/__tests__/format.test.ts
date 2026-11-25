import type { CheckInState } from '@/services/api';

import {
  canSnooze,
  checkInTone,
  groupCheckInTitle,
  intervalLabel,
  isDueSoon,
  myCountdown,
  personCheckInLabel,
} from '../format';

const now = new Date('2026-11-14T03:00:00Z');
const at = (min: number) => new Date(now.getTime() + min * 60_000).toISOString();
const state = (over: Partial<CheckInState> = {}): CheckInState => ({
  enabled: true,
  dueAt: at(20),
  lastCheckedInAt: null,
  snoozeUsed: false,
  stage: 0,
  ...over,
});

describe('myCountdown', () => {
  it('counts down to the next check-in', () => {
    expect(myCountdown(state(), now)).toMatch(/^Next check-in by .+ \(in 20 min\)\.$/);
  });

  it('says check in now around the due time', () => {
    expect(myCountdown(state({ dueAt: at(0) }), now)).toBe('Check in now.');
  });

  it('warns when the night is about to be told', () => {
    expect(myCountdown(state({ dueAt: at(-3), stage: 1 }), now)).toBe('3 min late. Your night will be told in 7 min.');
  });

  it('says plainly when the night was told', () => {
    expect(myCountdown(state({ dueAt: at(-12), stage: 3 }), now)).toMatch(/was told/);
  });

  it('covers off and not-started', () => {
    expect(myCountdown(state({ enabled: false, dueAt: null }), now)).toMatch(/off/);
    expect(myCountdown(state({ dueAt: null }), now)).toMatch(/start when the night starts/);
  });
});

describe('isDueSoon', () => {
  it('is true within 5 minutes or when late', () => {
    expect(isDueSoon(state({ dueAt: at(4) }), now)).toBe(true);
    expect(isDueSoon(state({ dueAt: at(-2) }), now)).toBe(true);
    expect(isDueSoon(state({ dueAt: at(20) }), now)).toBe(false);
    expect(isDueSoon(state({ dueAt: null }), now)).toBe(false);
  });
});

describe('personCheckInLabel', () => {
  it('puts a missed check-in first', () => {
    expect(personCheckInLabel(state({ stage: 3, lastCheckedInAt: at(-60) }), now)).toBe('Missed a check-in');
  });

  it('shows the last check-in time', () => {
    expect(personCheckInLabel(state({ lastCheckedInAt: at(-12) }), now)).toBe('Checked in 12 min ago');
    expect(personCheckInLabel(state({ lastCheckedInAt: at(0) }), now)).toBe('Checked in just now');
  });

  it('covers off and never checked in', () => {
    expect(personCheckInLabel(state({ enabled: false, dueAt: null }), now)).toBe('Check-ins off');
    expect(personCheckInLabel(state(), now)).toBe('Hasn’t checked in yet');
  });
});

describe('canSnooze', () => {
  it('allows one snooze, not after the night was told', () => {
    expect(canSnooze(state())).toBe(true);
    expect(canSnooze(state({ snoozeUsed: true }))).toBe(false);
    expect(canSnooze(state({ stage: 3 }))).toBe(false);
    expect(canSnooze(state({ enabled: false, dueAt: null }))).toBe(false);
  });
});

it('labels intervals', () => {
  expect(intervalLabel(45)).toBe('Every 45 minutes');
});

describe('groupCheckInTitle', () => {
  const p = (displayName: string, over: Partial<CheckInState> = {}) => ({ displayName, checkIn: state(over) });

  it('counts people on track out of people with check-ins on', () => {
    expect(groupCheckInTitle([p('A'), p('B'), p('C', { enabled: false })])).toBe('2 of 2 are checked in');
    expect(groupCheckInTitle([p('A'), p('B', { stage: 1 })])).toBe('1 of 2 are checked in');
    expect(groupCheckInTitle([p('A')])).toBe('1 of 1 is checked in');
  });

  it('puts a missed check-in first', () => {
    expect(groupCheckInTitle([p('A'), p('Maya', { stage: 3 })])).toBe('Maya missed a check-in');
    expect(groupCheckInTitle([p('A', { stage: 3 }), p('B', { stage: 3 })])).toBe('2 people missed a check-in');
  });

  it('says when nobody has check-ins on', () => {
    expect(groupCheckInTitle([p('A', { enabled: false })])).toBe('Check-ins are off');
  });
});

describe('checkInTone', () => {
  it('maps stages to dot colors', () => {
    expect(checkInTone(state())).toBe('ok');
    expect(checkInTone(state({ stage: 2 }))).toBe('warning');
    expect(checkInTone(state({ stage: 3 }))).toBe('danger');
    expect(checkInTone(state({ enabled: false }))).toBe('off');
  });
});
