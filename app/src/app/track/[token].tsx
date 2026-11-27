// What an emergency contact sees from their SOS link: where the person is, when it was
// last updated, and who's responding. No sign-in; the token is the key. Shows nothing
// for unknown or expired links, and no location once the SOS is over.
// (In the demo this opens in the app; the M7 web page will show the same thing.)
import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { NightMap } from '@/features/location/night-map';
import { formatAge } from '@/features/location/sharing';
import { formatTime } from '@/features/plans/format';
import { batteryLabel, replyLine } from '@/features/sos/format';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services';
import { Features } from '@/config/features';

const REFRESH_MS = 15_000;

function TrackingScreen() {
  const theme = useTheme();
  const { token } = useLocalSearchParams<{ token: string }>();
  const load = useCallback(() => api.tracking.info(token), [token]);
  const { data, error, loading, reload } = useFocusLoad(load);

  const live = data?.status === 'active';
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void reload(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [live, reload]);

  const call911 = () =>
    void Linking.openURL('tel:911').catch(() => Alert.alert('Couldn’t start the call', 'Dial 911 from your phone app.'));

  return (
    <Screen hasHeader onRefresh={reload}>
      <Stack.Screen options={{ title: 'SOS' }} />

      {data === undefined && loading ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" /> : null}
      {data === undefined && error ? <ThemedText themeColor="dangerText">{error}</ThemedText> : null}
      {data === null ? (
        <ThemedText themeColor="textSecondary">This link has expired or isn’t valid.</ThemedText>
      ) : null}

      {data ? (
        <>
          <View
            accessible
            accessibilityLiveRegion="polite"
            style={[styles.card, { backgroundColor: theme.surface, borderColor: live ? theme.danger : theme.border }]}>
            <ThemedText type="heading" themeColor={live ? 'dangerText' : 'text'}>
              {live
                ? `${data.name} sent an SOS`
                : data.status === 'false_alarm'
                  ? `${data.name}’s SOS was a false alarm`
                  : data.status === 'resolved'
                    ? `${data.name} marked themselves safe`
                    : `${data.name}’s SOS has ended`}
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              {live
                ? [`At ${formatTime(data.sentAt)}`, batteryLabel(data.batteryLevel)].filter(Boolean).join(' · ')
                : data.resolvedAt
                  ? `At ${formatTime(data.resolvedAt)}.`
                  : ''}
            </ThemedText>
          </View>

          {live && data.location ? (
            <>
              <View style={[styles.map, { borderColor: theme.border }]}>
                <NightMap
                  people={[
                    {
                      userId: 'sos',
                      name: data.name,
                      latitude: data.location.latitude,
                      longitude: data.location.longitude,
                      recordedAt: data.location.recordedAt,
                      isMe: false,
                    },
                  ]}
                  fallback={{ latitude: data.location.latitude, longitude: data.location.longitude }}
                  padding={{ top: 0, bottom: 0 }}
                  focus={{ userId: 'sos', at: 0 }}
                />
              </View>
              <ThemedText themeColor="textSecondary">
                Location updated {formatAge(data.location.recordedAt)}
                {data.location.accuracyM !== null ? ` (within about ${Math.round(data.location.accuracyM)} m)` : ''}.
              </ThemedText>
            </>
          ) : live ? (
            <ThemedText themeColor="textSecondary">Their phone hasn’t shared a location yet. Try calling them.</ThemedText>
          ) : null}

          {live ? (
            <Section title="Their friends">
              {data.responses.length === 0 ? (
                <Row title="Their friends were alerted" subtitle="Nobody has replied yet." icon="bell" />
              ) : (
                data.responses.map((r, i) => (
                  <Row key={`${r.name}-${i}`} title={replyLine(r.name, r.response, false)} subtitle={formatAge(r.at)} icon="person.fill" />
                ))
              )}
            </Section>
          ) : null}

          {live ? (
            <>
              <Button label="Call 911" icon="phone.fill" variant="danger" onPress={call911} />
              <ThemedText type="small" themeColor="textSecondary">
                If you think they’re in danger, call 911. This page updates on its own.
              </ThemedText>
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.two, padding: Spacing.four, borderRadius: Radius.lg, borderWidth: 2 },
  map: { height: 260, borderRadius: Radius.lg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
});

/** Emergency contacts are switched off (see config/features.ts): old links go Home. */
export default function TrackingScreenGate() {
  return Features.emergencyContacts ? <TrackingScreen /> : <Redirect href="/" />;
}
