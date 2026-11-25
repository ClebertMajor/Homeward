// Phylax brand pieces: logo, wordmark, green hero card, status pills and dots.
import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { AppInfo } from '@/config/app-info';
import { Radius, Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** App mark: a shield on a rounded tile. `inverted` = white tile for green backgrounds. */
export function Logo({ size = 32, inverted }: { size?: number; inverted?: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.logo,
        { width: size, height: size, borderRadius: size * 0.28, backgroundColor: inverted ? theme.onHero : theme.primary },
      ]}
      importantForAccessibility="no-hide-descendants">
      <Icon name="checkmark.shield.fill" size={Math.round(size * 0.62)} color={inverted ? 'primary' : 'onPrimary'} />
    </View>
  );
}

/** Logo + product name (read from config, never hardcoded). */
export function Wordmark({ size = 28, inverted }: { size?: number; inverted?: boolean }) {
  return (
    <View style={styles.wordmark} accessible accessibilityRole="header" accessibilityLabel={AppInfo.displayName}>
      <Logo size={size} inverted={inverted} />
      <ThemedText
        type="heading"
        themeColor={inverted ? 'onHero' : 'primaryText'}
        style={{ fontSize: size * 0.75, lineHeight: size, fontWeight: '700' }}>
        {AppInfo.displayName}
      </ThemedText>
    </View>
  );
}

/** Thin decorative rings used on green panels. */
export function HeroRings({ size = 220, style }: { size?: number; style?: ViewStyle }) {
  const theme = useTheme();
  return (
    <View pointerEvents="none" style={[styles.rings, style]} importantForAccessibility="no-hide-descendants">
      <View
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.heroRaised, opacity: 0.55 }}
      />
      <View
        style={[
          styles.ringLine,
          { width: size * 0.72, height: size * 0.72, borderRadius: size * 0.36, borderColor: theme.onHeroMuted },
        ]}
      />
    </View>
  );
}

/** Green brand card (live night, check-in status). Children go under the title. */
export function HeroCard({
  eyebrow,
  title,
  subtitle,
  children,
  accessibilityLabel,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  children?: ReactNode;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.hero, { backgroundColor: theme.hero }]}>
      <HeroRings size={200} style={styles.heroRings} />
      <View accessible accessibilityLabel={accessibilityLabel ?? [eyebrow, title, subtitle].filter(Boolean).join('. ')} style={styles.heroText}>
        {eyebrow ? <StatusPill label={eyebrow} tone="hero" /> : null}
        <ThemedText type="heading" themeColor="onHero" style={styles.heroTitle}>
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText type="small" themeColor="onHeroMuted">
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

type PillTone = 'hero' | 'brand' | 'people' | 'warning' | 'danger' | 'neutral';
const PILL: Record<PillTone, { bg: ThemeColor; ink: ThemeColor; dot: ThemeColor | null }> = {
  hero: { bg: 'heroRaised', ink: 'onHero', dot: 'online' },
  brand: { bg: 'primarySoft', ink: 'primaryText', dot: 'online' },
  warning: { bg: 'warningBg', ink: 'warningText', dot: null },
  danger: { bg: 'dangerBg', ink: 'dangerText', dot: null },
  neutral: { bg: 'surfaceRaised', ink: 'textSecondary', dot: null },
  people: { bg: 'peopleBg', ink: 'peopleText', dot: 'peopleText' },
};

/** Small rounded label: "GROUP ACTIVE", "Host", "Missed check-in". */
export function StatusPill({ label, tone = 'brand' }: { label: string; tone?: PillTone }) {
  const theme = useTheme();
  const { bg, ink, dot } = PILL[tone];
  return (
    <View style={[styles.pill, { backgroundColor: theme[bg] }]}>
      {dot ? <View style={[styles.pillDot, { backgroundColor: theme[dot] }]} /> : null}
      <ThemedText type="eyebrow" themeColor={ink} style={styles.pillText}>
        {label}
      </ThemedText>
    </View>
  );
}

export type DotTone = 'ok' | 'warning' | 'danger' | 'off';
const DOT: Record<DotTone, ThemeColor> = { ok: 'online', warning: 'warning', danger: 'danger', off: 'borderStrong' };

/** Status dot on people rows (decorative: the row's text says the same thing). */
export function StatusDot({ tone }: { tone: DotTone }) {
  const theme = useTheme();
  return (
    <View
      style={[styles.dot, { backgroundColor: theme[DOT[tone]], borderColor: theme.surface }]}
      importantForAccessibility="no-hide-descendants"
    />
  );
}

const styles = StyleSheet.create({
  logo: { alignItems: 'center', justifyContent: 'center' },
  wordmark: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  rings: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  ringLine: { position: 'absolute', borderWidth: 1, opacity: 0.25 },
  hero: { borderRadius: Radius.xl, padding: Spacing.four, gap: Spacing.three, overflow: 'hidden' },
  heroRings: { top: -90, right: -70 },
  heroText: { gap: Spacing.two },
  heroTitle: { fontSize: 26, lineHeight: 32, fontWeight: '500' },
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  pillDot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontSize: 11, lineHeight: 14, letterSpacing: 0.8 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
});
