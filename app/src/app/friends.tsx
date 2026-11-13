import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { choose, confirm } from '@/components/choose';
import { Avatar, Row, Section } from '@/components/list';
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
      <Screen hasHeader>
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
    <Screen hasHeader onRefresh={reload}>
      {busy ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Saving" /> : null}

      {data.incoming.length > 0 ? (
        <Section title="Requests">
          {data.incoming.map((p) => (
            <Row
              key={p.userId}
              title={p.displayName}
              subtitle="Wants to be friends"
              leading={<Avatar name={p.displayName} />}
              onPress={() => openRequest(p)}
              accessibilityHint="Accept or decline"
            />
          ))}
        </Section>
      ) : null}

      {data.friends.length > 0 ? (
        <Section title="Friends" footer="You can invite friends to a night out right from the app.">
          {data.friends.map((p) => (
            <Row key={p.userId} title={p.displayName} leading={<Avatar name={p.displayName} />} onPress={() => openFriend(p)} />
          ))}
        </Section>
      ) : null}

      {data.suggestions.length > 0 ? (
        <Section title="People you’ve been out with">
          {data.suggestions.map((p) => (
            <Row
              key={p.userId}
              title={p.displayName}
              detail="Add"
              leading={<Avatar name={p.displayName} />}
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
              leading={<Avatar name={p.displayName} />}
              onPress={() => openSent(p)}
            />
          ))}
        </Section>
      ) : null}

      <ThemedText themeColor="textSecondary" style={nothing ? styles.center : undefined}>
        {nothing
          ? 'No friends yet. After you’ve been out with someone, they show up here so you can add them.'
          : 'You can add anyone you’ve been in a night out with.'}
      </ThemedText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.three },
  center: { textAlign: 'center', paddingTop: Spacing.five },
});
