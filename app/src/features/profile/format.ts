// Pure helpers for profile customization (unit tested). Keep in step with
// supabase/migrations/*_profile_customization.sql.
import type { ThemeColor } from '@/constants/theme';

export const BIO_MAX = 80;

export const AVATAR_COLORS = ['green', 'mint', 'purple', 'amber', 'rose', 'sky', 'tan'] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export function isAvatarColor(value: unknown): value is AvatarColor {
  return typeof value === 'string' && (AVATAR_COLORS as readonly string[]).includes(value);
}

/** Theme tokens for each avatar color: circle fill and initials. */
export const AVATAR_TONES: Record<AvatarColor, { bg: ThemeColor; ink: ThemeColor; label: string }> = {
  green: { bg: 'primary', ink: 'onPrimary', label: 'Green' },
  mint: { bg: 'primarySoft', ink: 'primaryText', label: 'Mint' },
  purple: { bg: 'peopleBg', ink: 'peopleText', label: 'Purple' },
  amber: { bg: 'warningBg', ink: 'warningText', label: 'Amber' },
  rose: { bg: 'dangerBg', ink: 'dangerText', label: 'Rose' },
  sky: { bg: 'skyBg', ink: 'skyText', label: 'Sky' },
  tan: { bg: 'warmBg', ink: 'warmText', label: 'Tan' },
};

/** What the server will store: trimmed, single-spaced, null when blank. */
export function normalizeBio(input: string): string | null {
  const bio = input.replace(/\s+/g, ' ').trim();
  return bio.length === 0 ? null : bio;
}

/** Characters left, for the counter under the bio field. */
export function bioCharsLeft(input: string): number {
  return BIO_MAX - (normalizeBio(input)?.length ?? 0);
}
