import type { SymbolViewProps } from 'expo-symbols';
import { Children, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** A titled group of rows on a rounded card (iOS "inset grouped" style). */
export function Section({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const theme = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      {title ? (
        <ThemedText type="smallBold" themeColor="textSecondary" accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </ThemedText>
      ) : null}
      <View style={[styles.card, { backgroundColor: theme.surface }]}>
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
      {leading ?? (icon ? <Icon name={icon} color={destructive ? 'dangerText' : 'primaryText'} /> : null)}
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

/** Round initials badge for a person. */
export function Avatar({ name }: { name: string }) {
  const theme = useTheme();
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('') || '?';
  return (
    <View style={[styles.avatar, { backgroundColor: theme.surfaceRaised }]} importantForAccessibility="no-hide-descendants">
      <ThemedText type="smallBold" themeColor="primaryText" accessible={false}>
        {initials}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two },
  sectionTitle: { paddingHorizontal: Spacing.three, textTransform: 'uppercase', letterSpacing: 0.5 },
  sectionFooter: { paddingHorizontal: Spacing.three },
  card: { borderRadius: Radius.lg, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: Spacing.three },
  row: {
    minHeight: TapTarget + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  rowText: { flex: 1, gap: 2 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
