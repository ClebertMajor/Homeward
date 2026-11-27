import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { choose, confirm, type Choice } from '@/components/choose';
import { Icon } from '@/components/icon';
import { Avatar, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { CheckInCard } from '@/features/checkins/check-in-card';
import { myRide } from '@/features/drivers/format';
import { RidesCard } from '@/features/drivers/rides-card';
import { personCheckInLabel } from '@/features/checkins/format';
import { syncReminder } from '@/features/checkins/reminders';
import { useLocationSharing } from '@/features/location/location-sharing-provider';
import { NightMap, type MapPerson } from '@/features/location/night-map';
import { formatAge, REFRESH_INTERVAL_MS, sharingLabel, viewers } from '@/features/location/sharing';
import { YourLocationCard } from '@/features/location/your-location-card';
import { MAX_PEOPLE, nightActions, personActions, roleLabel } from '@/features/nights/format';
import { PeopleStrip } from '@/features/nights/people-strip';
import { endReasonLabel, formatTime, formatWhen } from '@/features/plans/format';
import { travelLabel } from '@/features/rides/heading-home';
import { HeadingHomeCard } from '@/features/rides/heading-home-card';
import { headingHomeFlow } from '@/features/rides/heading-home-flow';
import { SosButton } from '@/features/sos/sos-button';
import { useSos } from '@/features/sos/sos-provider';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type NightInvite, type SessionParticipant } from '@/services';

export default function NightScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const { refresh: refreshSharing } = useLocationSharing();
  const { profile } = useAuth();
  const scheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [sheetIndex, setSheetIndex] = useState(1);
  const [focus, setFocus] = useState<{ userId: string; at: number } | null>(null);
  const sos = useSos();
  const sheetRef = useRef<BottomSheet>(null);

  const load = useCallback(async () => {
    const session = await api.sessions.get(id);
    if (!session) return null;
    const participants = await api.sessions.listParticipants(id);
    const me = participants.find((p) => p.userId === user?.id) ?? null;
    const open = session.status === 'scheduled' || session.status === 'active';
    // Keep this phone's check-in reminders in step with the server's timer.
    void syncReminder({
      sessionId: id,
      title: session.plan.title,
      dueAt: me && session.status === 'active' ? me.checkIn.dueAt : null,
    });
    const [locations, invites, friends, myInvites, campuses, openSos, cars] = await Promise.all([
      // RLS returns only what you're allowed to see.
      me && session.status === 'active' ? api.location.listShared(id) : Promise.resolve([]),
      me && open ? api.invites.listForNight(id) : Promise.resolve([]),
      me ? api.friends.overview() : Promise.resolve(null),
      me ? Promise.resolve([]) : api.invites.listMine(),
      me ? api.profiles.listCampuses() : Promise.resolve([]),
      // An SOS must never stop the night from loading.
      me && session.status === 'active' ? api.sos.listOpen(id).catch(() => []) : Promise.resolve([]),
      // Rides are optional extras: a failure here never blocks the night.
      me && open ? api.drivers.list(id).catch(() => []) : Promise.resolve([]),
      // Keep the phone's sharing state in step with what this screen shows.
      refreshSharing(),
    ]);
    const linked = new Set(
      friends ? [...friends.friends, ...friends.outgoing, ...friends.incoming].map((p) => p.userId) : [],
    );
    const myInvite = myInvites.find((i) => i.sessionId === id) ?? null;
    const campus = campuses.find((c) => c.id === profile?.campus_id) ?? campuses[0] ?? null;
    return { session, participants, me, locations, invites, linked, myInvite, campus, openSos, cars };
  }, [id, user?.id, profile?.campus_id, refreshSharing]);
  const { data, error, loading, reload } = useFocusLoad(load);

  // While a night is open and this screen is showing, keep people, requests, and the map fresh.
  const open = data?.session.status === 'active' || data?.session.status === 'scheduled';
  useFocusEffect(
    useCallback(() => {
      if (!open) return;
      const timer = setInterval(() => void reload(), REFRESH_INTERVAL_MS);
      return () => clearInterval(timer);
    }, [open, reload]),
  );

  async function run(key: string, action: () => Promise<unknown>, after?: () => void) {
    setBusy(key);
    try {
      await action();
      after?.();
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      setBusy(null);
      void reload();
    }
  }

  if (data === undefined) {
    return (
      <Screen hasHeader>
        {loading ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" /> : null}
        {error ? (
          <>
            <ThemedText themeColor="dangerText">{error}</ThemedText>
            <Button label="Try again" variant="secondary" onPress={() => void reload()} />
          </>
        ) : null}
      </Screen>
    );
  }
  if (data === null) {
    return (
      <Screen hasHeader>
        <ThemedText type="heading">This night out isn’t available.</ThemedText>
        <ThemedText themeColor="textSecondary">It may have been canceled, or you’re not in it anymore.</ThemedText>
        <Button label="Go back" onPress={() => router.back()} />
      </Screen>
    );
  }

  const { session, participants, me, locations, invites, linked, myInvite, campus, openSos, cars } = data;
  const sessionId = session.id;
  const { plan } = session;
  const myRole = me?.role ?? null;
  const can = nightActions(session.status, myRole);

  const pointsByUser = new Map(locations.map((l) => [l.userId, l]));
  // Someone with an open SOS is on the map even if they weren't sharing.
  for (const a of openSos) {
    const shared = pointsByUser.get(a.userId);
    if (a.location && (!shared || new Date(shared.recordedAt) < new Date(a.location.recordedAt))) {
      pointsByUser.set(a.userId, { userId: a.userId, ...a.location });
    }
  }
  const mySos = openSos.find((a) => a.userId === user?.id) ?? null;
  const ride = myRide(cars, user?.id ?? null);
  // Heading home in a designated driver's car: "Riding with Maya".
  const ridingWith = ride.role === 'rider' && ride.car.status === 'driving' ? ride.car.driver.displayName : null;
  const mapPeople: MapPerson[] = participants.flatMap((p) => {
    const point = pointsByUser.get(p.userId);
    return point
      ? [{ userId: p.userId, name: p.displayName, latitude: point.latitude, longitude: point.longitude, recordedAt: point.recordedAt, isMe: p.userId === user?.id, avatarColor: p.avatarColor, photoUrl: p.photoUrl }]
      : [];
  });

  const waitingForHost = invites.filter((i) => i.status === 'awaiting_host');
  const invitedPending = invites.filter((i) => i.status === 'pending');

  const status = (() => {
    switch (session.status) {
      case 'active':
        return {
          icon: 'moon.stars.fill' as const,
          color: 'success' as const,
          title: 'Out now',
          detail: `Started ${formatTime(session.started_at ?? plan.starts_at)} · ends around ${formatTime(
            session.auto_end_at ?? plan.expected_end_at,
          )}`,
        };
      case 'scheduled':
        return {
          icon: 'calendar' as const,
          color: 'primaryText' as const,
          title: `Planned for ${formatWhen(plan.starts_at)}`,
          detail: 'Not started yet.',
        };
      case 'ended':
        return {
          icon: 'checkmark.circle' as const,
          color: 'textSecondary' as const,
          title: endReasonLabel(session.end_reason),
          detail: session.ended_at ? `At ${formatWhen(session.ended_at)}.` : '',
        };
      default:
        return { icon: 'xmark.circle' as const, color: 'textSecondary' as const, title: 'Canceled', detail: '' };
    }
  })();

  /** What the old people list showed for someone: role, check-in, and sharing. */
  function personStatus(p: SessionParticipant): string {
    const point = pointsByUser.get(p.userId);
    const parts = [p.role === 'member' ? null : roleLabel(p.role)];
    if (session.status === 'active') {
      parts.push(
        p.headingHome
          ? p.headingHome.stage >= 2
            ? `Not home yet (expected ${formatTime(p.headingHome.eta)})`
            : `Heading home: ${travelLabel(p.headingHome.travel).toLowerCase()}, home by ${formatTime(p.headingHome.eta)}`
          : personCheckInLabel(p.checkIn),
      );
      parts.push(
        p.locationSharing === 'sharing' && point
          ? `${sharingLabel('sharing')}, updated ${formatAge(point.recordedAt)}`
          : sharingLabel(p.locationSharing),
      );
    }
    return parts.filter(Boolean).join(' · ');
  }

  function openPerson(p: SessionParticipant) {
    const isMe = p.userId === user?.id;
    const powers = personActions(myRole, p.role, isMe);
    const choices: Choice[] = [];
    if (!isMe && me && !linked.has(p.userId)) {
      choices.push({
        label: 'Add friend',
        onPress: () =>
          void run('person', async () => {
            const result = await api.friends.request(p.userId);
            Alert.alert(
              result === 'accepted' ? 'You’re friends' : 'Request sent',
              result === 'accepted' ? `You and ${p.displayName} are now friends.` : `${p.displayName} can accept it from their Friends page.`,
            );
          }),
      });
    }
    if (powers.canMakeCohost) {
      choices.push({ label: 'Make co-host', onPress: () => void run('person', () => api.sessions.setRole(sessionId, p.userId, 'cohost')) });
    }
    if (powers.canMakeMember) {
      choices.push({ label: 'Make regular member', onPress: () => void run('person', () => api.sessions.setRole(sessionId, p.userId, 'member')) });
    }
    if (powers.canRemove) {
      choices.push({
        label: `Remove ${p.displayName}`,
        destructive: true,
        onPress: () =>
          confirm(
            `Remove ${p.displayName}?`,
            'They lose access right away, including locations.',
            'Remove',
            () => void run('person', () => api.sessions.remove(sessionId, p.userId)),
          ),
      });
    }
    if (session.status === 'active' && pointsByUser.has(p.userId)) {
      choices.unshift({
        label: 'Show on the map',
        onPress: () => {
          setFocus({ userId: p.userId, at: Date.now() });
          sheetRef.current?.snapToIndex(0);
        },
      });
    }
    choose(p.displayName, choices, personStatus(p));
  }

  function openRequest(i: NightInvite) {
    const who = i.invitee.displayName;
    choose(
      i.viaCode ? `${who} wants to join` : `${i.invitedBy?.displayName ?? 'Someone'} wants to invite ${who}`,
      [
        {
          label: i.viaCode ? `Let ${who} in` : 'Send the invite',
          onPress: () => void run('review', () => api.invites.review(i.id, true)),
        },
        { label: 'Turn down', destructive: true, onPress: () => void run('review', () => api.invites.review(i.id, false)) },
      ],
      i.viaCode ? `They used ${i.invitedBy?.displayName ?? 'someone'}’s code.` : undefined,
    );
  }

  function openInvited(i: NightInvite) {
    const mine = i.invitedBy?.userId === user?.id;
    if (!(mine || can.canReview)) return;
    choose(i.invitee.displayName, [
      { label: 'Cancel invite', destructive: true, onPress: () => void run('invite', () => api.invites.cancel(i.id)) },
    ]);
  }

  function headHome() {
    if (mySos) {
      Alert.alert('Your SOS is still on', 'Mark yourself safe (or a false alarm) first, so your night knows.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open my SOS', onPress: () => router.push({ pathname: '/sos/[id]', params: { id: mySos.id } }) },
      ]);
      return;
    }
    setBusy('home');
    void headingHomeFlow(sessionId, plan.title).finally(() => {
      setBusy(null);
      void reload();
    });
  }

  function leave() {
    if (mySos) {
      Alert.alert('Your SOS is still on', 'Mark yourself safe (or a false alarm) first, so your night knows.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open my SOS', onPress: () => router.push({ pathname: '/sos/[id]', params: { id: mySos.id } }) },
      ]);
      return;
    }
    const others = participants.filter((p) => p.userId !== user?.id);
    let message =
      session.status === 'active' ? 'You’ll leave this night out. Everyone else stays in.' : 'You’ll be taken off this plan.';
    if (others.length === 0) {
      message =
        session.status === 'active' ? 'You’re the last one in, so the night will end.' : 'You’re the only one, so the plan will be canceled.';
    } else if (myRole === 'host') {
      const next = [...others].sort((a, b) => Number(b.role === 'cohost') - Number(a.role === 'cohost'))[0];
      if (next) message = `${next.displayName} will become the host. ${message}`;
    }
    confirm(session.status === 'active' ? 'Leave this night?' : 'Can’t make it?', message, 'Leave', () =>
      void run('leave', () => api.sessions.leave(sessionId), () => router.back()),
    );
  }

  // -------------------------------------------------------------------------
  // Not in the night: an invite to answer, a request waiting for the host, or history.
  // -------------------------------------------------------------------------
  if (!me) {
    const pendingInvite = myInvite?.status === 'pending' ? myInvite : null;
    const myRequest = myInvite?.status === 'awaiting_host' ? myInvite : null;
    return (
      <>
        <Stack.Screen options={{ title: plan.title }} />
        <Screen
          hasHeader
          onRefresh={reload}
          footer={
            pendingInvite ? (
              <>
                <Button
                  label="I’m in"
                  icon="hand.raised.fill"
                  busy={busy === 'accept'}
                  onPress={() => void run('accept', () => api.invites.respond(pendingInvite.id, true))}
                />
                <Button
                  label="Can’t make it"
                  variant="secondary"
                  disabled={busy !== null}
                  onPress={() => void run('decline', () => api.invites.respond(pendingInvite.id, false), () => router.back())}
                />
              </>
            ) : myRequest ? (
              <Button
                label="Withdraw request"
                variant="secondary"
                busy={busy === 'withdraw'}
                onPress={() => void run('withdraw', () => api.invites.cancel(myRequest.id), () => router.back())}
              />
            ) : undefined
          }>
          <View
            accessible
            accessibilityLabel={
              pendingInvite
                ? `${pendingInvite.invitedBy?.displayName ?? 'Someone'} invited you. ${status.title}.`
                : myRequest
                  ? 'Waiting for the host to let you in.'
                  : `${status.title}. ${status.detail}`
            }
            style={[styles.status, { backgroundColor: theme.surface }]}>
            <Icon name={pendingInvite ? 'envelope.fill' : myRequest ? 'hourglass' : status.icon} size={28} color={status.color} />
            <View style={styles.flex}>
              <ThemedText type="heading">
                {pendingInvite
                  ? `${pendingInvite.invitedBy?.displayName ?? 'Someone'} invited you`
                  : myRequest
                    ? 'Waiting for the host'
                    : status.title}
              </ThemedText>
              <ThemedText themeColor="textSecondary">
                {pendingInvite
                  ? `${status.title}. If you join, they’ll see your name (and location, if you share it).`
                  : myRequest
                    ? 'You’re in once the host says yes.'
                    : status.detail}
              </ThemedText>
            </View>
          </View>
          {participants.length > 0 ? (
            <Section title="Who’s going">
              {participants.map((p) => (
                <Row key={p.userId} title={p.displayName} detail={p.role === 'member' ? undefined : roleLabel(p.role)} leading={<Avatar name={p.displayName} color={p.avatarColor} photoUrl={p.photoUrl} />} />
              ))}
            </Section>
          ) : null}
        </Screen>
      </>
    );
  }

  // -------------------------------------------------------------------------
  // In the night.
  // -------------------------------------------------------------------------
  const headerHeight = insets.top + 44;
  const sheetFractions = [0.22, 0.5, 0.92];
  const sheetHeight = windowHeight * (sheetFractions[sheetIndex] ?? 0.5);
  const sharingCount = mapPeople.length;
  const mapNotice =
    session.status === 'scheduled'
      ? 'The map goes live when the night starts'
      : sharingCount === 0
        ? 'Nobody’s sharing their location yet'
        : undefined;

  return (
    <>
      <Stack.Screen
        options={{
          title: plan.title,
          headerTransparent: true,
          headerBlurEffect: scheme === 'dark' ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight',
        }}
      />
      <View style={[styles.root, { backgroundColor: theme.background }]}>
        <NightMap
          people={mapPeople}
          fallback={
            campus
              ? { latitude: campus.center_lat, longitude: campus.center_lng }
              : { latitude: 39.8, longitude: -98.6 } // no campus loaded: middle of the US, zoomed out by the user
          }
          padding={{ top: headerHeight, bottom: Math.min(sheetHeight, windowHeight * 0.5) }}
          notice={mapNotice}
          focus={focus}
        />
        {session.status === 'active' ? (
          <View style={[styles.sosFloat, { top: headerHeight + Spacing.three }]}>
            <SosButton
              size="compact"
              nightTitle={plan.title}
              onSend={() =>
                void sos.send(sessionId).then((sosId) => router.push({ pathname: '/sos/[id]', params: { id: sosId } }))
              }
            />
          </View>
        ) : null}
        <BottomSheet
          ref={sheetRef}
          index={1}
          snapPoints={sheetFractions.map((f) => `${Math.round(f * 100)}%`)}
          onChange={(i) => {
            if (i >= 0) setSheetIndex(i);
          }}
          enableDynamicSizing={false}
          backgroundStyle={{ backgroundColor: theme.background }}
          handleIndicatorStyle={{ backgroundColor: theme.border, width: 44 }}
          accessible={false}>
          <BottomSheetScrollView
            contentContainerStyle={[styles.sheet, { paddingBottom: insets.bottom + Spacing.five }]}>
            {openSos.map((a) => {
              const mine = a.userId === user?.id;
              return (
                <View
                  key={`sos-${a.id}`}
                  style={[styles.missed, { backgroundColor: theme.danger, borderColor: theme.danger }]}>
                  <View
                    style={styles.missedHeader}
                    accessible
                    accessibilityLabel={`${mine ? 'Your SOS is on' : `${a.displayName} sent an SOS`}. ${
                      a.responses.length === 0 ? 'No responses yet.' : `${a.responses.length} responded.`
                    }`}>
                    <Icon name="sos" size={28} color="onDanger" />
                    <View style={styles.flex}>
                      <ThemedText type="heading" themeColor="onDanger">
                        {mine ? 'Your SOS is on' : `${a.displayName} sent an SOS`}
                      </ThemedText>
                      <ThemedText themeColor="onDanger">
                        {formatAge(a.createdAt)} ·{' '}
                        {a.responses.length === 0 ? 'no responses yet' : `${a.responses.length} responded`}
                      </ThemedText>
                    </View>
                  </View>
                  <Button
                    label={mine ? 'Open my SOS' : 'See where they are and reply'}
                    variant="secondary"
                    onPress={() => router.push({ pathname: '/sos/[id]', params: { id: a.id } })}
                  />
                </View>
              );
            })}

            <View style={styles.people}>
              <ThemedText type="smallBold" themeColor="textSecondary" accessibilityRole="header">
                {participants.length === 1 ? '1 person in' : `${participants.length} people in`}
              </ThemedText>
              <PeopleStrip
                people={participants}
                myUserId={user?.id ?? null}
                lastSeen={new Map(locations.map((l) => [l.userId, l.recordedAt]))}
                live={session.status === 'active'}
                onFocus={(userId) => {
                  setFocus({ userId, at: Date.now() });
                  sheetRef.current?.snapToIndex(0);
                }}
                onOptions={(userId) => {
                  const p = participants.find((x) => x.userId === userId);
                  if (p) openPerson(p);
                }}
              />
            </View>

            {can.canInvite ? (
              participants.length >= MAX_PEOPLE ? (
                <ThemedText themeColor="textSecondary">This night is full ({MAX_PEOPLE} people).</ThemedText>
              ) : (
                <Button
                  label="Invite people"
                  icon="person.badge.plus"
                  variant="secondary"
                  onPress={() => router.push({ pathname: '/invite/[id]', params: { id: sessionId } })}
                />
              )
            ) : null}

            {session.status === 'active'
              ? participants
                  .filter((p) => p.userId !== user?.id && (p.headingHome?.stage ?? 0) >= 2)
                  .map((p) => {
                    const point = pointsByUser.get(p.userId);
                    const eta = p.headingHome ? formatTime(p.headingHome.eta) : '';
                    return (
                      <View
                        key={`overdue-${p.userId}`}
                        style={[styles.missed, { backgroundColor: theme.surface, borderColor: theme.danger }]}>
                        <View
                          style={styles.missedHeader}
                          accessible
                          accessibilityLabel={`${p.displayName} isn’t home yet. They expected to be home by ${eta}.`}>
                          <Icon name="house.fill" size={28} color="dangerText" />
                          <View style={styles.flex}>
                            <ThemedText type="heading" themeColor="dangerText">
                              {p.displayName} isn’t home yet
                            </ThemedText>
                            <ThemedText themeColor="textSecondary">
                              They expected to be home by {eta}.{' '}
                              {point ? `Last shared location ${formatAge(point.recordedAt)}.` : 'Try calling or texting them.'}
                            </ThemedText>
                          </View>
                        </View>
                        {point ? (
                          <Button
                            label={`Show ${p.displayName} on the map`}
                            icon="location.fill"
                            variant="secondary"
                            onPress={() => {
                              setFocus({ userId: p.userId, at: Date.now() });
                              sheetRef.current?.snapToIndex(0);
                            }}
                          />
                        ) : null}
                      </View>
                    );
                  })
              : null}

            {session.status === 'active'
              ? participants
                  .filter((p) => p.userId !== user?.id && p.checkIn.stage >= 3)
                  .map((p) => {
                    const point = pointsByUser.get(p.userId);
                    return (
                      <View
                        key={`missed-${p.userId}`}
                        style={[styles.missed, { backgroundColor: theme.surface, borderColor: theme.danger }]}>
                        <View
                          style={styles.missedHeader}
                          accessible
                          accessibilityLabel={`${p.displayName} missed a check-in. ${
                            point ? `Last shared location ${formatAge(point.recordedAt)}.` : 'They’re not sharing their location.'
                          }`}>
                          <Icon name="exclamationmark.triangle.fill" size={28} color="dangerText" />
                          <View style={styles.flex}>
                            <ThemedText type="heading" themeColor="dangerText">
                              {p.displayName} missed a check-in
                            </ThemedText>
                            <ThemedText themeColor="textSecondary">
                              {point
                                ? `Last shared location ${formatAge(point.recordedAt)}.`
                                : 'They’re not sharing their location. Try calling or texting them.'}
                            </ThemedText>
                          </View>
                        </View>
                        {point ? (
                          <Button
                            label={`Show ${p.displayName} on the map`}
                            icon="location.fill"
                            variant="secondary"
                            onPress={() => {
                              setFocus({ userId: p.userId, at: Date.now() });
                              sheetRef.current?.snapToIndex(0);
                            }}
                          />
                        ) : null}
                      </View>
                    );
                  })
              : null}

            <View
              accessible
              accessibilityLabel={`${status.title}. ${status.detail} You’re ${myRole === 'member' ? 'a member' : `the ${roleLabel(myRole ?? 'member').toLowerCase()}`}.`}
              style={[styles.status, { backgroundColor: theme.surface }]}>
              <Icon name={status.icon} size={28} color={status.color} />
              <View style={styles.flex}>
                <ThemedText type="heading">{status.title}</ThemedText>
                {status.detail ? <ThemedText themeColor="textSecondary">{status.detail}</ThemedText> : null}
                {myRole && myRole !== 'member' ? (
                  <ThemedText type="smallBold" themeColor="primaryText">
                    You’re the {roleLabel(myRole).toLowerCase()}
                  </ThemedText>
                ) : null}
              </View>
            </View>

            {can.canStart || can.canLeave ? (
              <View style={styles.actions}>
                {can.canStart ? (
                  <Button
                    label="Start now"
                    icon="moon.stars.fill"
                    onPress={() => void run('start', () => api.sessions.start(sessionId))}
                    busy={busy === 'start'}
                  />
                ) : null}
                {can.canLeave && session.status === 'active' && !me.headingHome ? (
                  <Button
                    label="I’m heading home"
                    variant="secondary"
                    icon="house.fill"
                    onPress={headHome}
                    busy={busy === 'home'}
                    accessibilityHint="Pick how you're getting home; your night is told your ETA"
                  />
                ) : null}
                {can.canLeave && session.status !== 'active' ? (
                  <Button label="Can’t make it" variant="secondary" onPress={leave} busy={busy === 'leave'} />
                ) : null}
              </View>
            ) : null}

            {open ? (
              <RidesCard
                sessionId={sessionId}
                live={session.status === 'active'}
                cars={cars}
                people={participants}
                myUserId={user?.id ?? null}
                isManager={can.canReview}
                onChanged={() => void reload()}
              />
            ) : null}

            {session.status === 'active' && me.headingHome ? (
              <HeadingHomeCard
                sessionId={sessionId}
                state={me.headingHome}
                ridingWith={ridingWith}
                sosOpen={mySos !== null}
                onArrived={() => router.back()}
                onChanged={() => void reload()}
              />
            ) : null}

            {session.status === 'active' && !me.headingHome ? (
              <CheckInCard
                sessionId={sessionId}
                title={plan.title}
                state={me.checkIn}
                canSetInterval={can.canReview}
                intervalMinutes={session.check_in_interval_minutes}
                onChanged={() => void reload()}
              />
            ) : null}

            {session.status === 'active' && user ? (
              <YourLocationCard
                sessionId={sessionId}
                state={me.locationSharing}
                viewerNames={viewers(participants, user.id).map((p) => p.displayName)}
                onChanged={() => void reload()}
              />
            ) : null}

            {can.canReview && waitingForHost.length > 0 ? (
              <Section title="Waiting for your OK">
                {waitingForHost.map((i) => (
                  <Row
                    key={i.id}
                    title={i.viaCode ? `${i.invitee.displayName} wants to join` : `Invite ${i.invitee.displayName}?`}
                    subtitle={i.viaCode ? `Used ${i.invitedBy?.displayName ?? 'someone'}’s code` : `${i.invitedBy?.displayName ?? 'Someone'} wants to invite them`}
                    icon="hourglass"
                    onPress={() => openRequest(i)}
                    accessibilityHint="Approve or turn down"
                  />
                ))}
              </Section>
            ) : null}

            {invitedPending.length > 0 || (!can.canReview && waitingForHost.length > 0) ? (
              <Section title="Invited">
                {invitedPending.map((i) => (
                  <Row
                    key={i.id}
                    title={i.invitee.displayName}
                    subtitle={`Invited by ${i.invitedBy?.displayName ?? 'someone'} · hasn’t answered`}
                    leading={<Avatar name={i.invitee.displayName} color={i.invitee.avatarColor} photoUrl={i.invitee.photoUrl} />}
                    onPress={i.invitedBy?.userId === user?.id || can.canReview ? () => openInvited(i) : undefined}
                  />
                ))}
                {!can.canReview
                  ? waitingForHost.map((i) => (
                      <Row
                        key={i.id}
                        title={i.invitee.displayName}
                        subtitle={i.viaCode ? 'Asked to join · waiting for the host' : 'Waiting for the host’s OK'}
                        leading={<Avatar name={i.invitee.displayName} color={i.invitee.avatarColor} photoUrl={i.invitee.photoUrl} />}
                        onPress={i.invitedBy?.userId === user?.id ? () => openInvited(i) : undefined}
                      />
                    ))
                  : null}
              </Section>
            ) : null}

            {can.canEnd || can.canCancel || (can.canLeave && session.status === 'active') ? (
              <Section>
                {can.canLeave && session.status === 'active' ? (
                  <Row title="Leave this night" icon="rectangle.portrait.and.arrow.right" onPress={leave} />
                ) : null}
                {can.canEnd ? (
                  <Row
                    title="End the night for everyone"
                    icon="stop.circle"
                    destructive
                    onPress={() =>
                      confirm('End the night for everyone?', 'Sharing stops and locations are deleted.', 'End night', () =>
                        void run('end', () => api.sessions.end(sessionId)),
                      )
                    }
                  />
                ) : null}
                {can.canCancel ? (
                  <Row
                    title="Cancel plan"
                    icon="xmark.circle"
                    destructive
                    onPress={() =>
                      confirm('Cancel this plan?', 'It’s canceled for everyone.', 'Cancel plan', () =>
                        void run('cancel', () => api.sessions.cancel(sessionId), () => router.back()),
                      )
                    }
                  />
                ) : null}
              </Section>
            ) : null}
          </BottomSheetScrollView>
        </BottomSheet>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  sosFloat: { position: 'absolute', left: Spacing.three },
  sheet: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, gap: Spacing.four },
  actions: { gap: Spacing.two },
  people: { gap: Spacing.two },
  flex: { flex: 1, gap: Spacing.one },
  missed: { gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg, borderWidth: 2 },
  missedHeader: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  status: { flexDirection: 'row', gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg, alignItems: 'flex-start' },
});
