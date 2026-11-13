// Pure helpers for nights out, invites, and friends (unit tested).
// The "can..." helpers mirror the server rules so the UI only offers what will work;
// the server still enforces everything.
import type { NightRole, SessionStatus } from '@/services/api';

export const MAX_PEOPLE = 10;

/** Removes spaces, dashes, etc. and uppercases: " abcd-efgh " -> "ABCDEFGH". */
export function normalizeInviteCode(input: string): string {
  return input.replace(/[^a-z0-9]/gi, '').toUpperCase();
}

/** Splits an 8-character code in half so it's easier to read aloud: "ABCD EFGH". */
export function displayInviteCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)} ${code.slice(4)}` : code;
}

/** VoiceOver reads codes letter by letter instead of as a word. */
export function spokenInviteCode(code: string): string {
  return code.split('').join(' ');
}

export function roleLabel(role: NightRole): string {
  return role === 'host' ? 'Host' : role === 'cohost' ? 'Co-host' : 'Member';
}

export function isManager(role: NightRole | null): boolean {
  return role === 'host' || role === 'cohost';
}

export function peopleCountLabel(count: number): string {
  return count === 1 ? '1 person' : `${count} people`;
}

/** What you can do with a night (null role = you're not in it). */
export function nightActions(status: SessionStatus, myRole: NightRole | null) {
  const inIt = myRole !== null;
  const open = status === 'scheduled' || status === 'active';
  const manager = isManager(myRole);
  return {
    canStart: inIt && status === 'scheduled',
    canLeave: inIt && open,
    canInvite: inIt && open,
    canReview: manager && open,
    canEnd: manager && status === 'active',
    canCancel: manager && status === 'scheduled',
  };
}

/** What you can do to someone else in the night. */
export function personActions(myRole: NightRole | null, theirRole: NightRole, isMe: boolean) {
  if (isMe || myRole === null) return { canMakeCohost: false, canMakeMember: false, canRemove: false };
  const host = myRole === 'host';
  return {
    canMakeCohost: host && theirRole === 'member',
    canMakeMember: host && theirRole === 'cohost',
    canRemove: host || (myRole === 'cohost' && theirRole === 'member'),
  };
}

/** Explains what your code does, based on your role. */
export function codeHint(myRole: NightRole): string {
  return isManager(myRole)
    ? 'Anyone with your code joins right away. Only share it with people you trust.'
    : 'People who use your code need the host’s OK before they’re in.';
}

/** Copy for the share sheet. The app name comes from config (never hardcoded). */
export function shareMessage(appName: string, nightTitle: string, code: string): string {
  return `Join my night out "${nightTitle}" on ${appName}. Open the app, tap "Join with a code", and enter ${displayInviteCode(code)}.`;
}
