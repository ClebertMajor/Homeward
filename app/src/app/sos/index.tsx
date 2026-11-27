// Emergency screen: hold-to-send SOS to your live night, plus 911 and campus security.
// Reachable from Home and the night's map; an iOS Shortcut can open it too (see
// docs/demo-workarounds.md).
import { router, Stack } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { EmergencyCalls } from '@/features/sos/emergency-calls';
import { SosButton } from '@/features/sos/sos-button';
import { useSos } from '@/features/sos/sos-provider';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services';

export default function EmergencyScreen() {
  const theme = useTheme();
  const { profile } = useAuth();
  const sos = useSos();

  const load = useCallback(async () => {
    const [nights, mine, campuses] = await Promise.all([
      api.sessions.listMine(),
      api.sos.listMineOpen(),
      api.profiles.listCampuses(),
    ]);
    const live = nights.find((n) => n.status === 'active') ?? null;
    const campus = campuses.find((c) => c.id === profile?.campus_id) ?? campuses[0] ?? null;
    return { live, mine, campus };
  }, [profile?.campus_id]);
  const { data, error, loading, reload } = useFocusLoad(load);

  const open = data?.mine[0] ?? null;
  const live = data?.live ?? null;

  return (
    <Screen hasHeader>
      <Stack.Screen options={{ title: 'Emergency' }} />

      {!data && loading ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" /> : null}
      {error && !data ? (
        <>
          <ThemedText themeColor="dangerText">{error}</ThemedText>
          <Button label="Try again" variant="secondary" onPress={() => void reload()} />
        </>
      ) : null}

      {open ? (
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.danger }]}>
          <ThemedText type="heading" themeColor="dangerText">
            Your SOS is on
          </ThemedText>
          <ThemedText themeColor="textSecondary">Your night can see where you are and who’s responding.</ThemedText>
          <Button label="Open my SOS" variant="danger" onPress={() => router.push({ pathname: '/sos/[id]', params: { id: open.id } })} />
        </View>
      ) : live ? (
        <View style={styles.center}>
          <SosButton
            nightTitle={live.plan.title}
            onSend={() => void sos.send(live.id).then((id) => router.replace({ pathname: '/sos/[id]', params: { id } }))}
          />
          <ThemedText type="defaultBold" style={styles.centerText}>
            Sends an alert with your location to everyone in {live.plan.title}.
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.centerText}>
            You’ll have 5 seconds to cancel.
          </ThemedText>
        </View>
      ) : data ? (
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <Icon name="moon.zzz" color="textSecondary" />
          <ThemedText type="defaultBold">You’re not in a night out</ThemedText>
          <ThemedText themeColor="textSecondary">SOS alerts your group once a night starts. Need help now? Call below.</ThemedText>
        </View>
      ) : null}

      {/* Always shown, even while loading or offline. */}
      <EmergencyCalls campus={data?.campus ?? null} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.four },
  centerText: { textAlign: 'center' },
  card: { gap: Spacing.two, padding: Spacing.four, borderRadius: Radius.lg, borderWidth: 2, borderColor: 'transparent' },
});
