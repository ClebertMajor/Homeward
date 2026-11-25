import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { choose, confirm } from '@/components/choose';
import { Avatar, IconTile, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type Person } from '@/services';

export default function FriendsScreen() {
  const theme = useTheme();
  const load = useCallback(async () => {
    const [overview, suggestions] = await Promise.all([api.friends.overview(), api.friends.suggestions()]);
    return { ...overview, suggestions };
  }, []);
  const { data, error, loading, reload } = useFocusLoad(load);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      setBusy(false);
      void reload();
    }
  }

  function openRequest(p: Person) {
    choose(`${p.displayName} wants to be friends`, [
      { label: 'Accept', onPress: () => void run(() => api.friends.respond(p.userId, true)) },
      { label: 'Decline', destructive: true, onPress: () => void run(() => api.friends.respond(p.userId, false)) },
    ]);
  }

  function openFriend(p: Person) {
    choose(p.displayName, [
      {
        label: 'Remove friend',
        destructive: true,
        onPress: () =>
          confirm(`Remove ${p.displayName}?`, 'You won’t see each other in your friends lists anymore.', 'Remove', () =>
            void run(() => api.friends.remove(p.userId)),
          ),
      },
    ]);
  }

  function openSent(p: Person) {
    choose(`Request to ${p.displayName}`, [
      { label: 'Withdraw request', destructive: true, onPress: () => void run(() => api.friends.remove(p.userId)) },
    ]);
  }

  if (!data) {
    return (
      <Screen sky inTabs hasHeader>
        {loading ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading friends" /> : null}
        {error ? (
          <View style={styles.block}>
            <ThemedText themeColor="dangerText">{error}</ThemedText>
            <Button label="Try again" variant="secondary" onPress={() => void reload()} />
          </View>
        ) : null}
      </Screen>
    );
  }

  const nothing =
    data.friends.length === 0 && data.incoming.length === 0 && data.outgoing.length === 0 && data.suggestions.length === 0;

  return (
    <Screen sky inTabs hasHeader centered={nothing} onRefresh={reload}>
      {busy ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Saving" /> : null}

      {data.incoming.length > 0 ? (
        <Section title="Requests">
          {data.incoming.map((p) => (
            <Row
              key={p.userId}
              title={p.displayName}
              subtitle="Wants to be friends"
              leading={<Avatar name={p.displayName} color={p.avatarColor} photoUrl={p.photoUrl} />}
              onPress={() => openRequest(p)}
              accessibilityHint="Accept or decline"
            />
          ))}
        </Section>
      ) : null}

      {data.friends.length > 0 ? (
        <Section title="Friends">
          {data.friends.map((p) => (
            <Row key={p.userId} title={p.displayName} subtitle={p.bio ?? undefined} leading={<Avatar name={p.displayName} color={p.avatarColor} photoUrl={p.photoUrl} />} onPress={() => openFriend(p)} />
          ))}
        </Section>
      ) : null}

      {data.suggestions.length > 0 ? (
        <Section title="You’ve been out with">
          {data.suggestions.map((p) => (
            <Row
              key={p.userId}
              title={p.displayName}
              detail="Add"
              leading={<Avatar name={p.displayName} color={p.avatarColor} photoUrl={p.photoUrl} />}
              onPress={() =>
                void run(async () => {
                  const status = await api.friends.request(p.userId);
                  if (status === 'accepted') Alert.alert('You’re friends', `You and ${p.displayName} are now friends.`);
                })
              }
              accessibilityHint="Sends a friend request"
            />
          ))}
        </Section>
      ) : null}

      {data.outgoing.length > 0 ? (
        <Section title="Sent">
          {data.outgoing.map((p) => (
            <Row
              key={p.userId}
              title={p.displayName}
              subtitle="Request sent"
              leading={<Avatar name={p.displayName} color={p.avatarColor} photoUrl={p.photoUrl} />}
              onPress={() => openSent(p)}
            />
          ))}
        </Section>
      ) : null}

      {nothing ? (
        <View style={styles.empty}>
          <View style={[styles.halo, { backgroundColor: theme.peopleBg }]}>
            <IconTile name="person.2.fill" tone="people" size={52} />
          </View>
          <ThemedText type="heading" accessibilityRole="header" style={styles.center}>
            No friends yet
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.center}>
            People you go out with show up here.
          </ThemedText>
          <View style={styles.emptyAction}>
            <Button label="Plan a night out" icon="moon.stars.fill" variant="secondary" onPress={() => router.push('/plans/new')} />
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.three },
  center: { textAlign: 'center' },
  empty: { alignItems: 'center', gap: Spacing.three },
  halo: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.two },
  emptyAction: { alignSelf: 'stretch', paddingTop: Spacing.two },
});
