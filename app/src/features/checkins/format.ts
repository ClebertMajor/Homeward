// Pure helpers for check-ins (unit tested). The server owns the timers; these only
// describe them. Keep in step with supabase/migrations/*_check_ins.sql.
import type { CheckInState } from '@/services/api';

/** Interval a host can pick: 15 minutes to 2 hours in 5-minute steps (server enforces the same). */
export const INTERVAL_MIN = 15;
export const INTERVAL_MAX = 120;
export const INTERVAL_STEP = 5;
export const INTERVAL_CHOICES: readonly number[] = Array.from(
  { length: (INTERVAL_MAX - INTERVAL_MIN) / INTERVAL_STEP + 1 },
  (_, i) => INTERVAL_MIN + i * INTERVAL_STEP,
);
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
  return state.dueAt ? 'Not checked in' : 'Check-ins on';
}

export function canSnooze(state: CheckInState): boolean {
  return state.enabled && state.dueAt !== null && !state.snoozeUsed && state.stage < 3;
}

/** "45 min", "1 hour", "1 hr 15 min", "2 hours" (wheel rows). */
export function durationLabel(minutesValue: number): string {
  const h = Math.floor(minutesValue / 60);
  const m = minutesValue % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return h === 1 ? '1 hour' : `${h} hours`;
  return `${h} hr ${m} min`;
}

/** "Every 45 minutes", "Every hour", "Every 1 hr 15 min", "Every 2 hours". */
export function intervalLabel(minutesValue: number): string {
  if (minutesValue < 60) return `Every ${minutesValue} minutes`;
  if (minutesValue === 60) return 'Every hour';
  return `Every ${durationLabel(minutesValue)}`;
}

/** The night's check-in picture for the group card: "3 of 3 are checked in", "Maya missed a check-in". */
export function groupCheckInTitle(people: { displayName: string; checkIn: CheckInState }[]): string {
  const missed = people.filter((p) => p.checkIn.stage >= 3);
  if (missed.length === 1 && missed[0]) return `${missed[0].displayName} missed a check-in`;
  if (missed.length > 1) return `${missed.length} people missed a check-in`;
  const on = people.filter((p) => p.checkIn.enabled);
  if (on.length === 0) return 'Check-ins are off';
  const fine = on.filter((p) => p.checkIn.stage === 0).length;
  return `${fine} of ${on.length} ${on.length === 1 ? 'is' : 'are'} checked in`;
}

/** Status dot color for someone's check-in: ok, warning (reminded), danger (missed), off. */
export function checkInTone(state: CheckInState): 'ok' | 'warning' | 'danger' | 'off' {
  if (state.stage >= 3) return 'danger';
  if (!state.enabled) return 'off';
  return state.stage > 0 ? 'warning' : 'ok';
}
