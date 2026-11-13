// Pure helpers for check-ins (unit tested). The server owns the timers; these only
// describe them. Keep in step with supabase/migrations/*_check_ins.sql.
import type { CheckInState } from '@/services/api';

export const INTERVAL_CHOICES = [45, 50, 55, 60] as const;
export const GRACE_MINUTES = 5;
export const NIGHT_TOLD_AFTER_MINUTES = 10;
export const SNOOZE_MINUTES = 15;

const MINUTE = 60_000;

function clock(d: Date): string {
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function minutes(ms: number): string {
  const m = Math.max(1, Math.round(ms / MINUTE));
  return m === 1 ? '1 min' : `${m} min`;
}

/** Your own countdown: "Next check-in by 11:42 PM (in 12 min)", "Check in now", "12 min late". */
export function myCountdown(state: CheckInState, now: Date = new Date()): string {
  if (!state.enabled) return 'Check-ins are off for you tonight.';
  if (!state.dueAt) return 'Check-ins start when the night starts.';
  const due = new Date(state.dueAt);
  const ms = due.getTime() - now.getTime();
  if (ms > MINUTE) return `Next check-in by ${clock(due)} (in ${minutes(ms)}).`;
  if (ms > -MINUTE) return 'Check in now.';
  if (state.stage >= 3) return `${minutes(-ms)} late. Your night was told you missed a check-in.`;
  const untilNight = due.getTime() + NIGHT_TOLD_AFTER_MINUTES * MINUTE - now.getTime();
  return `${minutes(-ms)} late. Your night will be told in ${minutes(untilNight)}.`;
}

/** Is it time to nudge you on screen? */
export function isDueSoon(state: CheckInState, now: Date = new Date()): boolean {
  return state.dueAt !== null && new Date(state.dueAt).getTime() - now.getTime() <= 5 * MINUTE;
}

/** Someone else's status for the people list. */
export function personCheckInLabel(state: CheckInState, now: Date = new Date()): string {
  if (state.stage >= 3) return 'Missed a check-in';
  if (!state.enabled) return 'Check-ins off';
  if (state.lastCheckedInAt) {
    const ago = Math.max(0, now.getTime() - new Date(state.lastCheckedInAt).getTime());
    return ago < MINUTE ? 'Checked in just now' : `Checked in ${minutes(ago)} ago`;
  }
  return state.dueAt ? 'Hasn’t checked in yet' : 'Check-ins on';
}

export function canSnooze(state: CheckInState): boolean {
  return state.enabled && state.dueAt !== null && !state.snoozeUsed && state.stage < 3;
}

export function intervalLabel(minutesValue: number): string {
  return `Every ${minutesValue} minutes`;
}
