// Activity: what needs you (invites, join requests, friend requests) and what's happened in
// nights you're in (SOS, replies, check-ins, heading home). Night alerts are deleted when the
// night ends, so this never becomes a history.
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { StatusDot, type DotTone } from '@/components/brand';
import { Button } from '@/components/button';
import { Avatar, IconTile, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useActivity } from '@/features/activity/activity-provider';
import type { ActivityItem, ActivityTarget, ActivityTone } from '@/features/activity/format';
import { useTheme } from '@/hooks/use-theme';

const DOT: Record<ActivityTone, DotTone | null> = { danger: 'danger', warning: 'warning', ok: 'ok', people: null };

function open(target: ActivityTarget) {
  if (target.to === 'sos') router.push({ pathname: '/sos/[id]', params: { id: target.id } });
  else if (target.to === 'night') router.push({ pathname: '/sessions/[id]', params: { id: target.id } });
  else router.push('/friends');
}

function ItemRow({ item }: { item: ActivityItem }) {
  const dot = DOT[item.tone];
  return (
    <Row
      title={item.title}
      subtitle={item.subtitle}
      onPress={() => open(item.target)}
      leading={
        <View>
          {item.person ? (
            <Avatar name={item.person.displayName} size={40} color={item.person.avatarColor} photoUrl={item.person.photoUrl} />
          ) : (
            <IconTile name="bell.fill" size={40} />
          )}
          {dot ? (
            <View style={styles.dot}>
              <StatusDot tone={dot} />
            </View>
          ) : null}
        </View>
      }
    />
  );
}

export default function ActivityScreen() {
  const theme = useTheme();
  const { feed, error, loading, reload, markSeen } = useActivity();

  // Opening Activity clears the badge; so does leaving it (for anything that came in meanwhile).
  useFocusEffect(
    useCallback(() => {
      markSeen();
      void reload();
      return markSeen;
    }, [markSeen, reload]),
  );

  const empty = feed && feed.needsYou.length === 0 && feed.tonight.length === 0;

  return (
    <Screen sky inTabs hasHeader centered={Boolean(empty)} onRefresh={reload}>
      {loading && !feed ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" /> : null}

      {error && !feed ? (
        <View style={styles.block}>
          <ThemedText themeColor="dangerText">{error}</ThemedText>
          <Button label="Try again" variant="secondary" onPress={() => void reload()} />
        </View>
      ) : null}

      {feed && feed.needsYou.length > 0 ? (
        <Section title="Needs you">
          {feed.needsYou.map((item) => (
            <ItemRow key={item.key} item={item} />
          ))}
        </Section>
      ) : null}

      {feed && feed.tonight.length > 0 ? (
        <Section title="Tonight">
          {feed.tonight.map((item) => (
            <ItemRow key={item.key} item={item} />
          ))}
        </Section>
      ) : null}

      {empty ? (
        <View style={styles.empty}>
          <IconTile name="bell" size={64} />
          <ThemedText type="heading" accessibilityRole="header" style={styles.center}>
            All quiet
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.center}>
            Invites, friend requests and updates from your nights out show up here.
          </ThemedText>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.three },
  dot: { position: 'absolute', right: -2, bottom: -2 },
  empty: { alignItems: 'center', gap: Spacing.three },
  center: { textAlign: 'center' },
});
