// Pure helpers for group screens (unit tested).
import type { GroupRole } from '@/services/api';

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

export function roleLabel(role: GroupRole): string {
  return role === 'owner' ? 'Owner' : role === 'admin' ? 'Admin' : 'Member';
}

export function memberCountLabel(count: number): string {
  return count === 1 ? '1 person' : `${count} people`;
}

/** "Expires today", "Expires tomorrow", or "Expires in 5 days". */
export function expiresLabel(expiresAt: string, now: Date = new Date()): string {
  const ms = new Date(expiresAt).getTime() - now.getTime();
  if (ms <= 0) return 'Expired';
  const days = Math.floor(ms / 86_400_000);
  if (days === 0) return 'Expires today';
  if (days === 1) return 'Expires tomorrow';
  return `Expires in ${days} days`;
}

/** What the current user is allowed to do to another member (mirrors the server rules). */
export function memberActions(myRole: GroupRole, theirRole: GroupRole, isMe: boolean) {
  if (isMe) return { canChangeRole: false, canRemove: false };
  return {
    canChangeRole: myRole === 'owner',
    canRemove: myRole === 'owner' || (myRole === 'admin' && theirRole === 'member'),
  };
}

export function canManageInvites(role: GroupRole): boolean {
  return role === 'owner' || role === 'admin';
}

export const MAX_GROUP_MEMBERS = 10;
