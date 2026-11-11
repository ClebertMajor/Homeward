/**
 * Semantic color tokens. Screens use these names, never raw hex values.
 *
 * Rules:
 * - Red (`danger`) is reserved for SOS and destructive actions so it always reads as serious.
 * - Designed dark-first: the app is used at night, outdoors, often with a dimmed screen.
 * - Contrast (WCAG): every text token is >= 4.5:1 on background/surface/surfaceRaised in its
 *   theme; onPrimary/onDanger are >= 4.8:1 on their fills. Re-check if you change a value.
 */
import { Platform } from 'react-native';

export const Colors = {
  dark: {
    background: '#0B1220',
    surface: '#151E2E',
    surfaceRaised: '#1E293B',
    border: '#475569',
    text: '#F1F5F9',
    textSecondary: '#A9B6C8',
    primary: '#2563EB',
    onPrimary: '#FFFFFF',
    primaryText: '#8AB4FF',
    danger: '#DC2626',
    onDanger: '#FFFFFF',
    dangerText: '#FF8A8A',
    success: '#34D399',
  },
  light: {
    background: '#F5F7FA',
    surface: '#FFFFFF',
    surfaceRaised: '#EDF1F6',
    border: '#CBD5E1',
    text: '#0B1220',
    textSecondary: '#475467',
    primary: '#2563EB',
    onPrimary: '#FFFFFF',
    primaryText: '#1D4ED8',
    danger: '#DC2626',
    onDanger: '#FFFFFF',
    dangerText: '#B91C1C',
    success: '#047857',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;
export type Theme = { [K in ThemeColor]: string };

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

/** 4pt rhythm. */
export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = { sm: 10, md: 14, lg: 20, pill: 999 } as const;

/** Minimum height for anything tappable. Apple's minimum is 44pt; we go bigger. */
export const TapTarget = 56;

export const MaxContentWidth = 640;
