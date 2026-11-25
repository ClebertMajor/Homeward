import { Image } from 'expo-image';
import type { SymbolViewProps } from 'expo-symbols';
import { Children, isValidElement, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget, type ThemeColor } from '@/constants/theme';
import { AVATAR_TONES, type AvatarColor } from '@/features/profile/format';
import { useTheme } from '@/hooks/use-theme';

/** A titled group of rows on an outlined card. */
export function Section({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const theme = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      {title ? (
        <ThemedText type="eyebrow" themeColor="primaryText" accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </ThemedText>
      ) : null}
      <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        {rows.map((row, i) => (
          <View key={row.key ?? i}>
            {i > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
            {row}
          </View>
        ))}
      </View>
      {footer ? (
        <ThemedText type="small" themeColor="textSecondary" style={styles.sectionFooter}>
          {footer}
        </ThemedText>
      ) : null}
    </View>
  );
}

type Tone = 'brand' | 'danger' | 'warning' | 'people';
const TILE: Record<Tone, { bg: ThemeColor; ink: ThemeColor }> = {
  brand: { bg: 'primarySoft', ink: 'primaryText' },
  danger: { bg: 'dangerBg', ink: 'dangerText' },
  warning: { bg: 'warningBg', ink: 'warningText' },
  people: { bg: 'peopleBg', ink: 'peopleText' },
};

/** Rounded square with an icon in it (leading element on rows and empty states). */
export function IconTile({ name, tone = 'brand', size = 40 }: { name: SymbolViewProps['name']; tone?: Tone; size?: number }) {
  const theme = useTheme();
  const { bg, ink } = TILE[tone];
  return (
    <View
      style={[styles.tile, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: theme[bg] }]}
      importantForAccessibility="no-hide-descendants">
      <Icon name={name} size={Math.round(size * 0.5)} color={ink} />
    </View>
  );
}

type RowProps = {
  title: string;
  subtitle?: string;
  /** Short text on the right (e.g., a role). */
  detail?: string;
  leading?: ReactNode;
  icon?: SymbolViewProps['name'];
  destructive?: boolean;
  onPress?: () => void;
  accessibilityHint?: string;
};

export function Row({ title, subtitle, detail, leading, icon, destructive, onPress, accessibilityHint }: RowProps) {
  const theme = useTheme();
  const label = [title, subtitle, detail].filter(Boolean).join(', ');
  const body = (
    <View style={styles.row}>
      {leading ?? (icon ? <IconTile name={icon} tone={destructive ? 'danger' : 'brand'} size={36} /> : null)}
      <View style={styles.rowText}>
        <ThemedText type="defaultBold" themeColor={destructive ? 'dangerText' : 'text'}>
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText type="small" themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {detail ? (
        <ThemedText type="small" themeColor="textSecondary">
          {detail}
        </ThemedText>
      ) : null}
      {onPress && !destructive ? <Icon name="chevron.right" size={16} color="textSecondary" /> : null}
    </View>
  );

  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [{ backgroundColor: pressed ? theme.surfaceRaised : 'transparent' }]}>
      {body}
    </Pressable>
  );
}

/** Initials for a name: "Maya Allen" → "MA". */
export function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || '?'
  );
}

const DEFAULT_TONES: { bg: ThemeColor; ink: ThemeColor }[] = [
  { bg: 'peopleBg', ink: 'peopleText' },
  { bg: 'warmBg', ink: 'warmText' },
  { bg: 'primarySoft', ink: 'primaryText' },
];

/**
 * Round badge for a person: their photo if they set one, otherwise initials on their chosen
 * color (or a color picked from their name, so the same person always looks the same).
 */
export function Avatar({
  name,
  size = 40,
  color,
  photoUrl,
}: {
  name: string;
  size?: number;
  color?: AvatarColor | null;
  photoUrl?: string | null;
}) {
  const theme = useTheme();
  // Remember which link failed, so a new photo gets a fresh try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const tone = color ? AVATAR_TONES[color] : (DEFAULT_TONES[hash % DEFAULT_TONES.length] ?? DEFAULT_TONES[0]);
  if (photoUrl && photoUrl !== failedUrl) {
    return (
      <Image
        source={{ uri: photoUrl }}
        onError={() => setFailedUrl(photoUrl)}
        contentFit="cover"
        transition={150}
        accessible={false}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme[tone.bg] }}
      />
    );
  }
  return (
    <View
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme[tone.bg] }]}
      importantForAccessibility="no-hide-descendants">
      <ThemedText
        type="smallBold"
        themeColor={tone.ink}
        accessible={false}
        style={size >= 64 ? styles.avatarLarge : undefined}>
        {initialsOf(name)}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two },
  sectionTitle: { paddingHorizontal: Spacing.one },
  sectionFooter: { paddingHorizontal: Spacing.one },
  card: { borderRadius: Radius.lg, borderWidth: 1, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: Spacing.three },
  row: {
    minHeight: TapTarget + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  rowText: { flex: 1, gap: 2 },
  tile: { alignItems: 'center', justifyContent: 'center' },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarLarge: { fontSize: 22, lineHeight: 28 },
});
