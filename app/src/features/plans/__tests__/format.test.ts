import { clampEnd, defaultPlanTimes, endReasonLabel, formatWhen, nowForStart, sessionActions } from '../format';

const HOUR = 3_600_000;

describe('defaultPlanTimes', () => {
  it('starts at the next whole hour and runs 5 hours', () => {
    const now = new Date(2026, 10, 14, 20, 37);
    const { startsAt, expectedEndAt } = defaultPlanTimes(now);
    expect(startsAt).toEqual(new Date(2026, 10, 14, 21, 0));
    expect(expectedEndAt.getTime() - startsAt.getTime()).toBe(5 * HOUR);
  });
});

describe('clampEnd', () => {
  const start = new Date(2026, 10, 14, 21, 0);
  it('pushes an end before the start to 30 minutes after', () => {
    expect(clampEnd(start, new Date(2026, 10, 14, 20, 0)).getTime() - start.getTime()).toBe(30 * 60_000);
  });
  it('caps at 18 hours (the server limit)', () => {
    expect(clampEnd(start, new Date(start.getTime() + 30 * HOUR)).getTime() - start.getTime()).toBe(18 * HOUR);
  });
  it('leaves valid ends alone', () => {
    const end = new Date(start.getTime() + 4 * HOUR);
    expect(clampEnd(start, end)).toEqual(end);
  });
});

describe('nowForStart', () => {
  it('is slightly in the past', () => {
    const now = new Date();
    expect(nowForStart(now).getTime()).toBeLessThan(now.getTime());
  });
});

describe('formatWhen', () => {
  const now = new Date(2026, 10, 14, 18, 0);
  it('says today / tomorrow', () => {
    expect(formatWhen(new Date(2026, 10, 14, 21, 0), now)).toMatch(/^Today /);
    expect(formatWhen(new Date(2026, 10, 15, 1, 0), now)).toMatch(/^Tomorrow /);
  });
});

describe('endReasonLabel', () => {
  it('explains why a night ended', () => {
    expect(endReasonLabel('timed_out')).toBe('Ended automatically');
    expect(endReasonLabel('everyone_left')).toMatch(/everyone left/);
    expect(endReasonLabel(null)).toBe('Ended');
  });
});

describe('sessionActions (mirrors server rules)', () => {
  const scheduled = { status: 'scheduled' as const, plan: { created_by: 'creator' } };
  const active = { status: 'active' as const, plan: { created_by: 'creator' } };
  const ended = { status: 'ended' as const, plan: { created_by: 'creator' } };

  it('any member can start a scheduled night', () => {
    expect(sessionActions(scheduled, 'member', 'me', false).canStart).toBe(true);
    expect(sessionActions(scheduled, null, 'me', false).canStart).toBe(false);
  });

  it('members join active nights they are not in, and leave ones they are in', () => {
    expect(sessionActions(active, 'member', 'me', false)).toMatchObject({ canJoin: true, canLeave: false });
    expect(sessionActions(active, 'member', 'me', true)).toMatchObject({ canJoin: false, canLeave: true });
  });

  it('only owners/admins end for everyone', () => {
    expect(sessionActions(active, 'member', 'me', true).canEnd).toBe(false);
    expect(sessionActions(active, 'admin', 'me', true).canEnd).toBe(true);
    expect(sessionActions(active, 'owner', 'me', false).canEnd).toBe(true);
  });

  it('creator or owner/admin can cancel before it starts', () => {
    expect(sessionActions(scheduled, 'member', 'creator', false).canCancel).toBe(true);
    expect(sessionActions(scheduled, 'member', 'me', false).canCancel).toBe(false);
    expect(sessionActions(scheduled, 'admin', 'me', false).canCancel).toBe(true);
    expect(sessionActions(active, 'owner', 'me', false).canCancel).toBe(false);
  });

  it('nothing is possible on an ended night', () => {
    expect(sessionActions(ended, 'owner', 'creator', true)).toEqual({
      canStart: false,
      canJoin: false,
      canLeave: false,
      canEnd: false,
      canCancel: false,
    });
  });
});
