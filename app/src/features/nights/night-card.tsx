// A night on the home screen: date block (or a live badge), name, when/where/who, and status pills.
import { Pressable, StyleSheet, View } from 'react-native';

import { StatusPill } from '@/components/brand';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { formatTime, formatWhen } from '@/features/plans/format';
import { useTheme } from '@/hooks/use-theme';
import type { NightSummary } from '@/services';

import { isManager, peopleCountLabel, roleLabel } from './format';

export function NightCard({ night, onPress }: { night: NightSummary; onPress: () => void }) {
  const theme = useTheme();
  const live = night.status === 'active';
  const starts = new Date(night.plan.starts_at);
  const when = live ? `Out now since ${formatTime(night.started_at ?? night.plan.starts_at)}` : formatWhen(night.plan.starts_at);
  const details = [when, night.plan.place_name, peopleCountLabel(night.peopleCount)].filter(Boolean).join(' · ');
  const label = [
    night.plan.title,
    night.someoneMissed ? 'Someone missed a check-in' : null,
    details,
    isManager(night.myRole) ? `You’re the ${roleLabel(night.myRole).toLowerCase()}` : null,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Opens the night"
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: theme.surface,
          borderColor: night.someoneMissed ? theme.danger : live ? theme.accent : theme.border,
          opacity: pressed ? 0.8 : 1,
        },
      ]}>
      <View
        style={[styles.date, { backgroundColor: live ? theme.hero : theme.surfaceRaised }]}
        importantForAccessibility="no-hide-descendants">
        {live ? (
          <Icon name="moon.stars.fill" size={24} color="onHero" />
        ) : (
          <>
            <ThemedText type="heading" style={styles.day}>
              {starts.getDate()}
            </ThemedText>
            <ThemedText type="eyebrow" themeColor="dangerText" style={styles.month}>
              {starts.toLocaleDateString([], { month: 'short' })}
            </ThemedText>
          </>
        )}
      </View>
      <View style={styles.body}>
        <ThemedText type="defaultBold">{night.plan.title}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {details}
        </ThemedText>
        {live || night.someoneMissed || isManager(night.myRole) ? (
          <View style={styles.pills}>
            {night.someoneMissed ? <StatusPill label="Missed check-in" tone="danger" /> : null}
            {live && !night.someoneMissed ? <StatusPill label="Out now" tone="brand" /> : null}
            {isManager(night.myRole) ? <StatusPill label={roleLabel(night.myRole)} tone="neutral" /> : null}
          </View>
        ) : null}
      </View>
      <Icon name="chevron.right" size={16} color="textSecondary" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: TapTarget + 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  date: { width: 52, height: 52, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  day: { fontSize: 20, lineHeight: 22 },
  month: { fontSize: 10, lineHeight: 12 },
  body: { flex: 1, gap: 2 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.one, paddingTop: Spacing.one },
});
