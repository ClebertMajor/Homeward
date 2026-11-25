/**
 * Semantic color tokens. Screens use these names, never raw hex values.
 *
 * Palette: the Phylax brand sheet (docs: Phylax_LAM_UIUX.pdf, "Our color palette").
 * Light mode follows the hi-fi screens; dark mode is a matching deep-green theme for
 * use at night, outdoors, with a dimmed screen.
 *
 * Rules:
 * - Red (`danger`) is reserved for SOS, urgent alerts and destructive actions so it always reads as serious.
 * - Amber (`warning`) is for check-ins coming due. Purple (`people*`) is for avatars and people.
 * - Contrast (WCAG): every text token is >= 4.5:1 on background/surface/surfaceRaised in its
 *   theme; each `*Text` token is >= 4.5:1 on its `*Bg` token; onPrimary/onDanger/onHero are
 *   >= 4.9:1 on their fills. The brand red (#E63946) is darkened to #D62839 so white text on it
 *   passes. Re-check if you change a value.
 */
import { Platform } from 'react-native';

export const Colors = {
  light: {
    background: '#F4F7F4',
    surface: '#FFFFFF',
    surfaceRaised: '#EEF3EF',
    border: '#E4E9E5',
    /** Input and control outlines (stronger than dividers). */
    borderStrong: '#C9D3CC',
    text: '#17221C',
    textSecondary: '#5B6B62',
    primary: '#194D3B',
    onPrimary: '#FFFFFF',
    primaryText: '#194D3B',
    /** Mint tint: icon tiles, selected chips, tips. */
    primarySoft: '#D9F0E4',
    accent: '#2D7960',
    danger: '#D62839',
    onDanger: '#FFFFFF',
    dangerText: '#B4232F',
    dangerBg: '#FDE2E4',
    warning: '#F6C14B',
    warningText: '#8A5A00',
    warningBg: '#FFF5E0',
    success: '#2D7960',
    /** Live/OK status dot. */
    online: '#4CC38A',
    peopleText: '#5B3FC4',
    peopleBg: '#EFE8FF',
    warmText: '#7A4E33',
    warmBg: '#EFE3DA',
    skyText: '#1F5E8C',
    skyBg: '#E0F0FB',
    /** Green brand panels (sign-in hero, live night card). */
    hero: '#194D3B',
    heroRaised: '#235C48',
    onHero: '#FFFFFF',
    onHeroMuted: '#CFE8DB',
    /** Floating tab bar: frosted fill (when real Liquid Glass isn't available), edge and active bubble. */
    glass: 'rgba(255,255,255,0.93)',
    glassBorder: 'rgba(23,34,28,0.08)',
    glassActive: 'rgba(25,77,59,0.10)',
  },
  dark: {
    background: '#0E1A15',
    surface: '#16261F',
    surfaceRaised: '#1F3329',
    border: '#2A4036',
    borderStrong: '#3A5247',
    text: '#EEF5F0',
    textSecondary: '#A7BDB1',
    primary: '#2D7960',
    onPrimary: '#FFFFFF',
    primaryText: '#8FD6B3',
    primarySoft: '#1E3A2E',
    accent: '#8FD6B3',
    danger: '#D62839',
    onDanger: '#FFFFFF',
    dangerText: '#FF9A9F',
    dangerBg: '#3D1E22',
    warning: '#F6C14B',
    warningText: '#F6C14B',
    warningBg: '#3A3018',
    success: '#5FD3A0',
    online: '#4CC38A',
    peopleText: '#C4B5FD',
    peopleBg: '#2A2346',
    warmText: '#E8C3A8',
    warmBg: '#3A2C24',
    skyText: '#9CCBF0',
    skyBg: '#1C2E3D',
    hero: '#194D3B',
    heroRaised: '#235C48',
    onHero: '#FFFFFF',
    onHeroMuted: '#CFE8DB',
    glass: 'rgba(22,38,31,0.95)',
    glassBorder: 'rgba(207,232,219,0.14)',
    glassActive: 'rgba(143,214,179,0.16)',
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

export const Radius = { sm: 10, md: 14, lg: 18, xl: 24, pill: 999 } as const;

/** Minimum height for anything tappable. Apple's minimum is 44pt; we go bigger. */
export const TapTarget = 56;

export const MaxContentWidth = 640;
