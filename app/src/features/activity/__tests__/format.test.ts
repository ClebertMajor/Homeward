import type { ActivityAlert, InviteForMe, NightInvite, Person } from '@/services/api';

import { alertTitle, badgeLabel, buildActivity, unseenCount } from '../format';

const ME = 'me';
const now = new Date('2026-11-26T22:00:00Z');
const person = (userId: string, displayName: string): Person => ({ userId, displayName });

function alert(over: Partial<ActivityAlert> = {}): ActivityAlert {
  return {
    id: 'a1',
    kind: 'check_in_missed',
    sessionId: 'n1',
    nightTitle: 'Friday',
    subject: person('ana', 'Ana'),
    // The server's ISO format (+00:00), not the phone's (Z).
    createdAt: '2026-11-26T21:50:00+00:00',
    sos: null,
    response: null,
    ...over,
  };
}

const sos = (over: Partial<NonNullable<ActivityAlert['sos']>> = {}) => ({
  id: 's1',
  userId: 'clay',
  displayName: 'Clay',
  status: 'active' as const,
  resolvedBy: null,
  ...over,
});

describe('alertTitle', () => {
  it('names who sent an SOS', () => {
    expect(alertTitle(alert({ kind: 'sos', subject: person('clay', 'Clay'), sos: sos() }), ME)).toBe('Clay sent an SOS');
  });

  it('words replies for the sender and for everyone else', () => {
    const reply = (response: ActivityAlert['response'], owner = 'clay') =>
      alert({ kind: 'sos_response', sos: sos({ userId: owner }), response });
    expect(alertTitle(reply('on_my_way'), ME)).toBe('Ana is on the way');
    expect(alertTitle(reply('calling', ME), ME)).toBe('Ana is calling you');
    expect(alertTitle(reply('calling'), ME)).toBe('Ana is calling Clay');
    expect(alertTitle(reply('called_911'), ME)).toBe('Ana called 911');
  });

  it('words a resolved SOS and a false alarm', () => {
    expect(alertTitle(alert({ kind: 'sos_resolved', sos: sos({ status: 'resolved' }) }), ME)).toBe('Clay is safe');
    expect(alertTitle(alert({ kind: 'sos_resolved', sos: sos({ status: 'false_alarm' }) }), ME)).toBe(
      'Clay’s SOS was a false alarm',
    );
    expect(alertTitle(alert({ kind: 'sos_resolved', sos: sos({ userId: ME, status: 'resolved' }) }), ME)).toBe(
      'Your SOS is resolved',
    );
  });

  it('words check-ins and getting home', () => {
    expect(alertTitle(alert({ kind: 'check_in_missed' }), ME)).toBe('Ana missed a check-in');
    expect(alertTitle(alert({ kind: 'check_in_ok' }), ME)).toBe('Ana checked in');
    expect(alertTitle(alert({ kind: 'heading_home' }), ME)).toBe('Ana is heading home');
    expect(alertTitle(alert({ kind: 'got_home' }), ME)).toBe('Ana got home');
    expect(alertTitle(alert({ kind: 'home_overdue' }), ME)).toBe('Ana isn’t home yet');
  });
});

describe('designated driver alerts', () => {
  it('words the driver and rider alerts', () => {
    const maya = person('maya', 'Maya');
    expect(alertTitle(alert({ kind: 'dd_leaving', subject: maya }), ME)).toBe('Maya is leaving soon');
    expect(alertTitle(alert({ kind: 'dd_cancelled', subject: maya }), ME)).toBe('Maya can’t drive anymore');
    expect(alertTitle(alert({ kind: 'dd_removed', subject: maya }), ME)).toBe('You’re no longer in Maya’s car');
    expect(alertTitle(alert({ kind: 'dd_not_in_car' }), ME)).toBe('Ana isn’t in the car yet');
    expect(alertTitle(alert({ kind: 'dd_left_behind' }), ME)).toBe('Ana was left behind');
    expect(alertTitle(alert({ kind: 'dd_left_behind', subject: person(ME, 'Me') }), ME)).toBe('Your ride left without you');
  });

  it('shows a left-behind rider as urgent and opens the night', () => {
    const feed = buildActivity({ alerts: [alert({ kind: 'dd_left_behind' })], invites: [], joinRequests: [], friendRequests: [] }, ME, now);
    expect(feed.tonight[0]?.tone).toBe('danger');
    expect(feed.tonight[0]?.target).toEqual({ to: 'night', id: 'n1' });
  });
});

describe('buildActivity', () => {
  const invite: InviteForMe = {
    id: 'i1',
    sessionId: 'n2',
    invitee: person(ME, 'Me'),
    invitedBy: person('ana', 'Ana'),
    viaCode: false,
    status: 'pending',
    createdAt: '2026-11-26T20:00:00+00:00',
    night: {
      id: 'n2',
      status: 'scheduled',
      plan: { title: 'Saturday', starts_at: '2026-11-28T02:00:00+00:00' },
    } as InviteForMe['night'],
  };
  const joinRequest: NightInvite = {
    id: 'j1',
    sessionId: 'n1',
    invitee: person('bo', 'Bo'),
    invitedBy: null,
    viaCode: true,
    status: 'awaiting_host',
    createdAt: '2026-11-26T21:00:00+00:00',
  };

  const feed = buildActivity(
    {
      alerts: [
        alert({ id: 'old', kind: 'check_in_missed', createdAt: '2026-11-26T21:00:00+00:00' }),
        alert({ id: 'new', kind: 'check_in_ok', createdAt: '2026-11-26T21:30:00+00:00' }),
        alert({ id: 'sos', kind: 'sos', sos: sos(), createdAt: '2026-11-26T21:10:00+00:00' }),
      ],
      invites: [invite],
      joinRequests: [{ invite: joinRequest, nightTitle: 'Friday' }],
      friendRequests: [person('cy', 'Cy')],
    },
    ME,
    now,
  );

  it('puts things you can act on in "Needs you", newest first, friend requests last', () => {
    expect(feed.needsYou.map((i) => i.title)).toEqual([
      'Bo asked to join',
      'Ana invited you',
      'Cy sent you a friend request',
    ]);
    expect(feed.needsYou[0]?.subtitle).toBe('Friday · Needs your OK');
  });

  it('sorts tonight newest first and links each item to the right place', () => {
    expect(feed.tonight.map((i) => i.key)).toEqual(['alert:new', 'alert:sos', 'alert:old']);
    expect(feed.tonight.find((i) => i.key === 'alert:sos')?.target).toEqual({ to: 'sos', id: 's1' });
    expect(feed.tonight.find((i) => i.key === 'alert:old')?.target).toEqual({ to: 'night', id: 'n1' });
    expect(feed.needsYou.find((i) => i.key === 'friend:cy')?.target).toEqual({ to: 'friends' });
  });

  it('shows an open SOS as urgent, with its sender', () => {
    const item = feed.tonight.find((i) => i.key === 'alert:sos');
    expect(item?.tone).toBe('danger');
    expect(item?.subtitle).toBe('Friday · Open now · 50 min ago');
    expect(item?.person?.displayName).toBe('Clay');
  });
});

describe('unseenCount', () => {
  const feed = buildActivity(
    {
      alerts: [
        alert({ id: 'a', createdAt: '2026-11-26T21:00:00+00:00' }),
        alert({ id: 'b', createdAt: '2026-11-26T21:40:00+00:00' }),
      ],
      invites: [],
      joinRequests: [],
      friendRequests: [person('cy', 'Cy')],
    },
    ME,
    now,
  );

  it('counts everything when Activity was never opened', () => {
    expect(unseenCount(feed, null)).toBe(3);
  });

  it('counts alerts after your last visit, compared as times not text', () => {
    // Phone format (Z) between the two server-format times.
    expect(unseenCount(feed, '2026-11-26T21:30:00.000Z')).toBe(2);
  });

  it('keeps counting things that need you until you answer them', () => {
    expect(unseenCount(feed, now.toISOString())).toBe(1);
  });
});

describe('badgeLabel', () => {
  it('hides at zero and caps at 9+', () => {
    expect(badgeLabel(0)).toBeUndefined();
    expect(badgeLabel(3)).toBe('3');
    expect(badgeLabel(12)).toBe('9+');
  });
});
