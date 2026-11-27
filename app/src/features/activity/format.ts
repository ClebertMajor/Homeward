// Pure helpers for the Activity tab (unit tested): wording, grouping, and the badge count.
// Wording follows the push texts in supabase/migrations/*_heading_home.sql (send_pushes).
import { formatAge } from '@/features/location/sharing';
import { formatWhen } from '@/features/plans/format';
import type { ActivityAlert, InviteForMe, NightInvite, Person } from '@/services/api';

export type ActivityTone = 'danger' | 'warning' | 'ok' | 'people';

/** Where tapping an item goes. */
export type ActivityTarget = { to: 'night'; id: string } | { to: 'sos'; id: string } | { to: 'friends' };

export type ActivityItem = {
  key: string;
  title: string;
  subtitle: string;
  tone: ActivityTone;
  /** Who it's about, for the avatar. */
  person: Person | null;
  /** ISO time it happened (newest first within a section). */
  at: string;
  target: ActivityTarget;
};

export type ActivityFeed = {
  /** Things you can act on: invites, join requests for nights you host, friend requests. */
  needsYou: ActivityItem[];
  /** Alerts from nights you're in. */
  tonight: ActivityItem[];
};

/** A join request or invite waiting for your OK as a host or co-host. */
export type JoinRequest = { invite: NightInvite; nightTitle: string };

export type ActivityInput = {
  alerts: ActivityAlert[];
  invites: InviteForMe[];
  joinRequests: JoinRequest[];
  friendRequests: Person[];
};

/** Milliseconds for an ISO time ("" or junk sorts as oldest). Server and phone format ISO differently. */
function ms(iso: string | null): number {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

function newestFirst(a: ActivityItem, b: ActivityItem): number {
  return ms(b.at) - ms(a.at);
}

function sosOwner(a: ActivityAlert): string {
  return a.sos?.displayName ?? 'Someone';
}

export function alertTitle(a: ActivityAlert, myUserId: string | null): string {
  const name = a.subject.displayName;
  const mine = a.sos !== null && a.sos.userId === myUserId;
  switch (a.kind) {
    case 'sos':
      return `${sosOwner(a)} sent an SOS`;
    case 'sos_response':
      if (a.response === 'on_my_way') return `${name} is on the way`;
      if (a.response === 'calling') return `${name} is calling ${mine ? 'you' : sosOwner(a)}`;
      if (a.response === 'called_911') return `${name} called 911`;
      return `${name} replied to ${mine ? 'your' : `${sosOwner(a)}’s`} SOS`;
    case 'sos_resolved':
      if (a.sos?.status === 'false_alarm') return `${mine ? 'Your' : `${sosOwner(a)}’s`} SOS was a false alarm`;
      return mine ? 'Your SOS is resolved' : `${sosOwner(a)} is safe`;
    case 'check_in_missed':
      return `${name} missed a check-in`;
    case 'check_in_ok':
      return `${name} checked in`;
    case 'heading_home':
      return `${name} is heading home`;
    case 'got_home':
      return `${name} got home`;
    case 'home_overdue':
      return `${name} isn’t home yet`;
    // Designated driver. Subject: the driver (leaving, cancelled, removed) or the rider (not in car, left behind).
    case 'dd_leaving':
      return `${name} is leaving soon`;
    case 'dd_cancelled':
      return `${name} can’t drive anymore`;
    case 'dd_removed':
      return `You’re no longer in ${name}’s car`;
    case 'dd_not_in_car':
      return `${name} isn’t in the car yet`;
    case 'dd_left_behind':
      return a.subject.userId === myUserId ? 'Your ride left without you' : `${name} was left behind`;
  }
}

function alertTone(a: ActivityAlert): ActivityTone {
  switch (a.kind) {
    case 'sos':
      return a.sos?.status === 'active' ? 'danger' : 'people';
    case 'check_in_missed':
    case 'dd_not_in_car':
    case 'dd_left_behind':
      return 'danger';
    case 'home_overdue':
    case 'dd_leaving':
    case 'dd_cancelled':
    case 'dd_removed':
      return 'warning';
    case 'check_in_ok':
    case 'got_home':
    case 'sos_resolved':
      return 'ok';
    case 'sos_response':
    case 'heading_home':
      return 'people';
  }
}

function alertItem(a: ActivityAlert, myUserId: string | null, now: Date): ActivityItem {
  const open = a.kind === 'sos' && a.sos?.status === 'active';
  return {
    key: `alert:${a.id}`,
    title: alertTitle(a, myUserId),
    subtitle: [a.nightTitle, open ? 'Open now' : null, formatAge(a.createdAt, now)].filter(Boolean).join(' · '),
    tone: alertTone(a),
    // An SOS is about its sender; replies and check-ins are about the person named.
    person: a.kind === 'sos' && a.sos ? { userId: a.sos.userId, displayName: a.sos.displayName } : a.subject,
    at: a.createdAt,
    target: a.sos ? { to: 'sos', id: a.sos.id } : { to: 'night', id: a.sessionId },
  };
}

export function inviteTitle(i: InviteForMe): string {
  if (i.status === 'awaiting_host') return `Asked to join ${i.night.plan.title}`;
  return i.invitedBy ? `${i.invitedBy.displayName} invited you` : 'You’re invited';
}

export function inviteSubtitle(i: InviteForMe, now: Date = new Date()): string {
  if (i.status === 'awaiting_host') return 'Waiting for the host to let you in';
  return [i.night.plan.title, i.night.status === 'active' ? 'Out now' : formatWhen(i.night.plan.starts_at, now)].join(' · ');
}

function joinRequestTitle({ invite }: JoinRequest): string {
  if (invite.viaCode || !invite.invitedBy) return `${invite.invitee.displayName} asked to join`;
  return `${invite.invitedBy.displayName} invited ${invite.invitee.displayName}`;
}

export function buildActivity(input: ActivityInput, myUserId: string | null, now: Date = new Date()): ActivityFeed {
  const needsYou: ActivityItem[] = [
    ...input.invites.map(
      (i): ActivityItem => ({
        key: `invite:${i.id}`,
        title: inviteTitle(i),
        subtitle: inviteSubtitle(i, now),
        tone: 'people',
        person: i.invitedBy,
        at: i.createdAt,
        target: { to: 'night', id: i.sessionId },
      }),
    ),
    ...input.joinRequests.map(
      (r): ActivityItem => ({
        key: `join:${r.invite.id}`,
        title: joinRequestTitle(r),
        subtitle: `${r.nightTitle} · Needs your OK`,
        tone: 'warning',
        person: r.invite.invitee,
        at: r.invite.createdAt,
        target: { to: 'night', id: r.invite.sessionId },
      }),
    ),
    ...input.friendRequests.map(
      (p): ActivityItem => ({
        key: `friend:${p.userId}`,
        title: `${p.displayName} sent you a friend request`,
        subtitle: 'Accept or decline in Friends',
        tone: 'people',
        person: p,
        // Friend requests have no time in the overview; keep them at the end of the section.
        at: '',
        target: { to: 'friends' },
      }),
    ),
  ].sort(newestFirst);

  const tonight = input.alerts.map((a) => alertItem(a, myUserId, now)).sort(newestFirst);
  return { needsYou, tonight };
}

/**
 * The tab badge: everything that needs you (until you answer it), plus alerts newer than
 * the last time you opened Activity.
 */
export function unseenCount(feed: ActivityFeed, seenAt: string | null): number {
  const seen = ms(seenAt);
  const fresh = feed.tonight.filter((i) => ms(i.at) > seen).length;
  return feed.needsYou.length + fresh;
}

/** "9+" past nine, so the badge stays small. */
export function badgeLabel(count: number): string | undefined {
  if (count <= 0) return undefined;
  return count > 9 ? '9+' : String(count);
}
