// Pure helpers for plans and sessions (unit tested).
import type { GroupRole, SessionEndReason, SessionWithPlan } from '@/services/api';

const HOUR = 3_600_000;

/** Default times for a new plan: the next whole hour, running 5 hours. */
export function defaultPlanTimes(now: Date = new Date()): { startsAt: Date; expectedEndAt: Date } {
  const startsAt = new Date(now);
  startsAt.setMinutes(0, 0, 0);
  startsAt.setTime(startsAt.getTime() + HOUR);
  return { startsAt, expectedEndAt: new Date(startsAt.getTime() + 5 * HOUR) };
}

/** Keeps the end after the start and within the server's 18-hour limit. */
export function clampEnd(startsAt: Date, expectedEndAt: Date): Date {
  const min = startsAt.getTime() + 30 * 60_000;
  const max = startsAt.getTime() + 18 * HOUR;
  return new Date(Math.min(Math.max(expectedEndAt.getTime(), min), max));
}

/** "Starting now" plans start a minute in the past so clock drift can't make them "future". */
export function nowForStart(now: Date = new Date()): Date {
  return new Date(now.getTime() - 60_000);
}

export function formatTime(d: Date | string): string {
  return new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** "Today 9:00 PM", "Tomorrow 9:00 PM", or "Fri, Nov 14, 9:00 PM". */
export function formatWhen(d: Date | string, now: Date = new Date()): string {
  const date = new Date(d);
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000);
  if (days === 0) return `Today ${formatTime(date)}`;
  if (days === 1) return `Tomorrow ${formatTime(date)}`;
  if (days === -1) return `Yesterday ${formatTime(date)}`;
  return date.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function endReasonLabel(reason: SessionEndReason | null): string {
  switch (reason) {
    case 'ended_by_admin':
      return 'Ended by an owner or admin';
    case 'everyone_left':
      return 'Ended when everyone left';
    case 'timed_out':
      return 'Ended automatically';
    default:
      return 'Ended';
  }
}

/** What the current user can do with a session (mirrors the server rules). */
export function sessionActions(
  session: Pick<SessionWithPlan, 'status'> & { plan: { created_by: string | null } },
  myRole: GroupRole | null,
  myUserId: string | null,
  amIn: boolean,
) {
  const member = myRole !== null;
  const manager = myRole === 'owner' || myRole === 'admin';
  const active = session.status === 'active';
  const scheduled = session.status === 'scheduled';
  return {
    canStart: member && scheduled,
    canJoin: member && active && !amIn,
    canLeave: active && amIn,
    canEnd: manager && active,
    canCancel: scheduled && (manager || (myUserId !== null && session.plan.created_by === myUserId)),
  };
}
