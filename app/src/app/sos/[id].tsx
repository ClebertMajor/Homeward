// One SOS. The sender sees who's responding and resolves it ("I'm safe" / "False alarm").
// Everyone else in the night sees where they are, replies, and can call for help.
// Also shows "Sending…" while the phone retries with no signal.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Features } from '@/config/features';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { NightMap } from '@/features/location/night-map';
import { formatAge } from '@/features/location/sharing';
import { isManager } from '@/features/nights/format';
import { formatTime } from '@/features/plans/format';
import { EmergencyCalls } from '@/features/sos/emergency-calls';
import { displayPhone } from '@/features/contacts/format';
import {
  batteryLabel,
  directionsUrl,
  endedTitle,
  REPLIES,
  replyButtonLabel,
  replyLine,
  telUrl,
} from '@/features/sos/format';
import { GetHomeButton } from '@/features/rides/get-home-button';
import { useSos } from '@/features/sos/sos-provider';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type SosReply } from '@/services';

/** How often an open SOS refreshes on screen. */
const REFRESH_MS = 10_000;

export default function SosScreen() {
  const theme = useTheme();
  const { user, profile } = useAuth();
  const sos = useSos();
  const { id: routeId } = useLocalSearchParams<{ id: string }>();
  // If you already had an SOS open, the server kept that one.
  const id = sos.mergedInto.get(routeId) ?? routeId;
  const sending = sos.pendingIds.has(id);
  const failure = sos.failures.get(id);
  const [lookingUpPhone, setLookingUpPhone] = useState(false);

  const load = useCallback(async () => {
    const [alert, campuses] = await Promise.all([api.sos.get(id), api.profiles.listCampuses()]);
    const campus = campuses.find((c) => c.id === profile?.campus_id) ?? campuses[0] ?? null;
    if (!alert) return { alert: null, campus, night: null, participants: [], texted: [] };
    const [night, participants, contacts] = await Promise.all([
      api.sessions.get(alert.sessionId),
      api.sessions.listParticipants(alert.sessionId).catch(() => []),
      // Your own SOS: which emergency contacts got the text (confirmed ones only).
      Features.emergencyContacts && alert.userId === user?.id ? api.contacts.list().catch(() => []) : Promise.resolve([]),
    ]);
    const texted = contacts.filter((c) => c.status === 'confirmed').map((c) => c.name);
    return { alert, campus, night, participants, texted };
  }, [id, profile?.campus_id, user?.id]);
  const { data, error, reload } = useFocusLoad(load);

  // Reload as soon as it reaches the server, and every 10 s while it's open.
  useEffect(() => {
    if (!sending) void reload();
  }, [sending, reload]);
  const isOpen = data?.alert?.status === 'active';
  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => void reload(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [isOpen, reload]);

  // Opening someone else's open SOS counts as seeing it: the repeat alerts to you stop and
  // the sender sees you saw it. Once per SOS; the server ignores repeats anyway.
  const acked = useRef<string | null>(null);
  const othersOpenSos = isOpen && data?.alert && data.alert.userId !== user?.id ? data.alert.id : null;
  useEffect(() => {
    if (!othersOpenSos || acked.current === othersOpenSos) return;
    acked.current = othersOpenSos;
    api.sos.ack(othersOpenSos).catch(() => {
      acked.current = null; // try again on the next refresh
    });
  }, [othersOpenSos, data]);

  async function run(action: () => Promise<void>) {
    try {
      await action();
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      sos.refreshMine();
      void reload();
    }
  }

  const campus = data?.campus ?? null;

  // Not on the server yet (no signal) or couldn't be sent.
  if (!data?.alert) {
    return (
      <Screen hasHeader>
        <Stack.Screen options={{ title: 'SOS' }} />
        {failure ? (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.danger }]}>
            <ThemedText type="heading" themeColor="dangerText">
              Your SOS couldn’t be sent
            </ThemedText>
            <ThemedText themeColor="textSecondary">{failure} Call for help directly.</ThemedText>
          </View>
        ) : sending ? (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.danger }]}>
            <ActivityIndicator color={theme.danger} />
            <ThemedText type="heading" themeColor="dangerText">
              Sending your SOS…
            </ThemedText>
            <ThemedText themeColor="textSecondary">
              No connection yet. Your phone keeps trying, even if you close the app. If you can, call for help now.
            </ThemedText>
          </View>
        ) : error ? (
          <ThemedText themeColor="dangerText">{error}</ThemedText>
        ) : data ? (
          <ThemedText themeColor="textSecondary">This SOS isn’t available. It may have been from a night you’ve left.</ThemedText>
        ) : (
          <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" />
        )}
        <EmergencyCalls campus={campus} />
      </Screen>
    );
  }

  const { alert, night, participants } = data;
  const isMine = alert.userId === user?.id;
  const myRole = participants.find((p) => p.userId === user?.id)?.role ?? null;
  const myReply = alert.responses.find((r) => r.userId === user?.id)?.response ?? null;
  const nightTitle = night?.plan.title ?? 'your night';
  const nameOf = (userId: string | null) =>
    userId === user?.id ? 'you' : (participants.find((p) => p.userId === userId)?.displayName ?? 'someone');
  const battery = batteryLabel(alert.batteryLevel);
  // Saw it but hasn't replied (replies already say they've seen it).
  const seenOnly = alert.seenBy.filter((s) => !alert.responses.some((r) => r.userId === s.userId));

  function respond(reply: SosReply) {
    void run(() => api.sos.respond(alert.id, reply));
  }

  // "On my way": tell the night, and open directions to them in Apple Maps.
  function onMyWay() {
    respond('on_my_way');
    const spot = alert.location;
    if (!spot) {
      Alert.alert('No location yet', `${alert.displayName}’s phone hasn’t shared where they are. Try calling them.`);
      return;
    }
    void Linking.openURL(directionsUrl(spot.latitude, spot.longitude)).catch(() =>
      Alert.alert('Couldn’t open Maps', 'Use the map above to find them.'),
    );
  }

  // "Calling them": call the sender. If they never added a number, say so and don't
  // tell the night anyone is calling.
  async function callThem() {
    setLookingUpPhone(true);
    let phone: string | null;
    try {
      phone = await api.sos.callerPhone(alert.id);
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
      return;
    } finally {
      setLookingUpPhone(false);
    }
    if (!phone) {
      Alert.alert(
        `${alert.displayName} hasn’t added a phone number`,
        'They didn’t set one up, so there’s no number to call. Try finding them on the map, or call 911 if they’re in danger.',
      );
      return;
    }
    const number = phone;
    respond('calling');
    void Linking.openURL(telUrl(number)).catch(() =>
      Alert.alert('Couldn’t start the call', `Dial ${displayPhone(number)} from your phone app.`),
    );
  }

  function resolve(outcome: 'resolved' | 'false_alarm') {
    const go = () => void run(() => api.sos.resolve(alert.id, outcome));
    if (outcome === 'resolved' && isMine) return go();
    Alert.alert(
      outcome === 'false_alarm' ? 'Mark it a false alarm?' : `Mark ${alert.displayName} safe?`,
      `Everyone in ${nightTitle} will be told.`,
      [
        { text: 'Not yet', style: 'cancel' },
        { text: outcome === 'false_alarm' ? 'False alarm' : 'Mark safe', onPress: go },
      ],
    );
  }

  return (
    <Screen hasHeader onRefresh={reload}>
      <Stack.Screen options={{ title: isMine ? 'Your SOS' : `${alert.displayName}’s SOS` }} />

      <View
        accessible
        accessibilityLiveRegion="polite"
        style={[styles.card, { backgroundColor: theme.surface, borderColor: isOpen ? theme.danger : theme.border }]}>
        <ThemedText type="heading" themeColor={isOpen ? 'dangerText' : 'text'}>
          {isOpen ? (isMine ? 'Your SOS is on' : `${alert.displayName} needs help`) : endedTitle(alert, isMine)}
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          {isOpen
            ? isMine
              ? `Everyone in ${nightTitle} was told at ${formatTime(alert.createdAt)}.`
              : [`Sent ${formatAge(alert.createdAt)}`, battery].filter(Boolean).join(' · ')
            : alert.resolvedAt
              ? `At ${formatTime(alert.resolvedAt)}${
                  alert.resolvedBy && alert.resolvedBy !== alert.userId ? `, by ${nameOf(alert.resolvedBy)}` : ''
                }.`
              : ''}
        </ThemedText>
        {isOpen && isMine && Features.emergencyContacts ? (
          <ThemedText themeColor="textSecondary">
            {data.texted.length > 0
              ? `Texted your emergency contacts: ${data.texted.join(', ')}.`
              : 'You have no confirmed emergency contacts, so only your night was told.'}
          </ThemedText>
        ) : null}
      </View>

      {isOpen && alert.location ? (
        <View style={[styles.map, { borderColor: theme.border }]}>
          <NightMap
            people={[
              {
                userId: alert.userId,
                name: alert.displayName,
                latitude: alert.location.latitude,
                longitude: alert.location.longitude,
                recordedAt: alert.location.recordedAt,
                isMe: isMine,
              },
            ]}
            fallback={{ latitude: alert.location.latitude, longitude: alert.location.longitude }}
            padding={{ top: 0, bottom: 0 }}
            focus={{ userId: alert.userId, at: 0 }}
          />
        </View>
      ) : null}
      {isOpen ? (
        <ThemedText themeColor="textSecondary">
          {alert.location
            ? `Location updated ${formatAge(alert.location.recordedAt)}${
                alert.location.accuracyM !== null ? ` (within about ${Math.round(alert.location.accuracyM)} m)` : ''
              }.${isMine ? ' It updates while the app is open.' : ''}`
            : isMine
              ? 'Your phone couldn’t share a location. Turn on Location for this app so your night can find you.'
              : 'Their phone hasn’t shared a location. Try calling them.'}
        </ThemedText>
      ) : null}
      {isOpen && isMine && !alert.location ? (
        <Button label="Open Settings" variant="secondary" onPress={() => void Linking.openSettings()} />
      ) : null}

      {isOpen && !isMine ? (
        <View style={styles.actions}>
          <ThemedText type="smallBold" themeColor="textSecondary" accessibilityRole="header">
            Let everyone know
          </ThemedText>
          {REPLIES.map((r) => (
            <Button
              key={r}
              label={myReply === r ? `${replyButtonLabel(r)} ✓` : replyButtonLabel(r)}
              icon={r === 'on_my_way' ? 'map' : 'phone'}
              variant={myReply === r ? 'primary' : 'secondary'}
              busy={r === 'calling' && lookingUpPhone}
              onPress={r === 'on_my_way' ? onMyWay : () => void callThem()}
              accessibilityHint={
                r === 'on_my_way'
                  ? 'Tells everyone in the night and opens directions in Maps'
                  : `Calls ${alert.displayName} and tells everyone in the night`
              }
            />
          ))}
        </View>
      ) : null}

      <Section title="Responses">
        {alert.responses.length === 0 && seenOnly.length === 0 ? (
          <Row
            title={isMine && isOpen ? 'Your night got an alert' : 'No responses'}
            subtitle={isMine && isOpen ? 'Replies show up here. It keeps alerting anyone who hasn’t seen it.' : undefined}
            icon="bell"
          />
        ) : (
          <>
            {alert.responses.map((r) => (
              <Row
                key={r.userId}
                title={replyLine(r.userId === user?.id ? 'You' : r.displayName, r.response, isMine)}
                subtitle={formatAge(r.updatedAt)}
                icon={r.response === 'called_911' ? 'phone.fill' : r.response === 'calling' ? 'phone' : 'figure.walk'}
              />
            ))}
            {seenOnly.map((s) => (
              <Row
                key={`seen-${s.userId}`}
                title={s.userId === user?.id ? 'You saw it' : `${s.displayName} saw it`}
                subtitle={formatAge(s.seenAt)}
                icon="eye"
              />
            ))}
          </>
        )}
      </Section>

      <EmergencyCalls campus={campus} />

      {isOpen && isMine ? (
        <View style={styles.actions}>
          <Button label="I’m safe" icon="checkmark.shield.fill" onPress={() => resolve('resolved')} />
          <Button label="False alarm" variant="secondary" onPress={() => resolve('false_alarm')} />
        </View>
      ) : null}
      {isOpen && !isMine && isManager(myRole) ? (
        <Button label={`Mark ${alert.displayName} safe`} variant="secondary" onPress={() => resolve('resolved')} />
      ) : null}
      {/* Once it's over, a ride home is one tap away. */}
      {!isOpen && isMine ? <GetHomeButton variant="primary" /> : null}

      {night ? (
        <Section>
          <Row
            title={`Open ${night.plan.title}`}
            icon="map"
            onPress={() => router.push({ pathname: '/sessions/[id]', params: { id: night.id } })}
          />
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.two, padding: Spacing.four, borderRadius: Radius.lg, borderWidth: 2 },
  map: { height: 240, borderRadius: Radius.lg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  actions: { gap: Spacing.two },
});
