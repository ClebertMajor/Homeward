import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Avatar, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { syncAllReminders } from '@/features/checkins/reminders';
import { useLocationSharing } from '@/features/location/location-sharing-provider';
import { isManager, peopleCountLabel, roleLabel } from '@/features/nights/format';
import { formatTime, formatWhen } from '@/features/plans/format';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { GetHomeButton } from '@/features/rides/get-home-button';
import { useTheme } from '@/hooks/use-theme';
import { api, type InviteForMe, type NightSummary } from '@/services';

/** Re-check for new invites and requests while the home screen is open. */
const POLL_MS = 30_000;

function openNight(id: string) {
  router.push({ pathname: '/sessions/[id]', params: { id } });
}

function nightSubtitle(n: NightSummary): string {
  const when = n.status === 'active' ? `Out now since ${formatTime(n.started_at ?? n.plan.starts_at)}` : formatWhen(n.plan.starts_at);
  return [n.someoneMissed ? 'Someone missed a check-in' : null, when, n.plan.place_name, peopleCountLabel(n.peopleCount)]
    .filter(Boolean)
    .join(' · ');
}

function inviteTitle(i: InviteForMe): string {
  if (i.status === 'awaiting_host') return `Asked to join ${i.night.plan.title}`;
  return i.invitedBy ? `${i.invitedBy.displayName} invited you` : 'You’re invited';
}

function inviteSubtitle(i: InviteForMe): string {
  if (i.status === 'awaiting_host') return 'Waiting for the host to let you in';
  return [i.night.plan.title, i.night.status === 'active' ? 'Out now' : formatWhen(i.night.plan.starts_at)].join(' · ');
}

export default function HomeScreen() {
  const theme = useTheme();
  const { profile } = useAuth();
  const sharing = useLocationSharing();
  const load = useCallback(async () => {
    const [nights, invites, friends] = await Promise.all([
      api.sessions.listMine(),
      api.invites.listMine(),
      api.friends.overview(),
    ]);
    // Keep phone reminders in step with the server, and drop ones for nights you've left.
    void syncAllReminders(
      nights
        .filter((n) => n.status === 'active')
        .map((n) => ({ sessionId: n.id, title: n.plan.title, dueAt: n.myCheckInDueAt })),
    );
    return { nights, invites, friendRequests: friends.incoming.length };
  }, []);
  const { data, error, loading, reload } = useFocusLoad(load);

  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => void reload(), POLL_MS);
      return () => clearInterval(timer);
    }, [reload]),
  );

  const actions = (
    <>
      <Button label="Plan a night out" icon="moon.stars.fill" onPress={() => router.push('/plans/new')} />
      <Button label="Join with a code" icon="ticket" variant="secondary" onPress={() => router.push('/join')} />
      {data?.nights.some((n) => n.status === 'active') ? <GetHomeButton /> : null}
    </>
  );
  const empty = data && data.nights.length === 0 && data.invites.length === 0;
  // Who can see you, by night (you can only share in a live night you're in).
  const sharingNights = (data?.nights ?? []).filter((n) => sharing.sharingSessionIds.includes(n.id));
  const sharingWith =
    sharingNights.length > 0 ? `people in ${sharingNights.map((n) => n.plan.title).join(', ')}` : 'people in tonight’s night out';

  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable
              onPress={() => router.push('/sos')}
              accessibilityRole="button"
              accessibilityLabel="Emergency"
              accessibilityHint="SOS to your night, 911, and campus police"
              hitSlop={12}
              style={[styles.sosPill, { backgroundColor: theme.danger }]}>
              <ThemedText type="smallBold" style={{ color: theme.onDanger }} allowFontScaling={false}>
                SOS
              </ThemedText>
            </Pressable>
          ),
          headerRight: () => (
            <View style={styles.headerButtons}>
              <Pressable
                onPress={() => router.push('/friends')}
                accessibilityRole="button"
                accessibilityLabel={
                  data && data.friendRequests > 0 ? `Friends, ${data.friendRequests} new requests` : 'Friends'
                }
                hitSlop={12}
                style={styles.headerButton}>
                <Icon name="person.2" color="primaryText" size={24} />
                {data && data.friendRequests > 0 ? (
                  <View style={[styles.badge, { backgroundColor: theme.primary }]} />
                ) : null}
              </Pressable>
              <Pressable
                onPress={() => router.push('/settings')}
                accessibilityRole="button"
                accessibilityLabel="Settings"
                hitSlop={12}
                style={styles.headerButton}>
                <Icon name="gearshape" color="primaryText" size={24} />
              </Pressable>
            </View>
          ),
        }}
      />
      <Screen hasHeader onRefresh={reload} footer={data && !empty ? actions : undefined}>
        {profile ? <ThemedText themeColor="textSecondary">Hey {profile.display_name}.</ThemedText> : null}

        {sharing.sharingSessionIds.length > 0 ? (
          // Slim bar: who can see you + one-tap stop (CLAUDE.md misuse rules).
          <View style={[styles.sharingBar, { backgroundColor: theme.surface }]}>
            <View
              style={styles.sharingText}
              accessible
              accessibilityLabel={`You’re sharing your location with ${sharingWith}.`}>
              <Icon name="location.fill" size={20} color="success" />
              <ThemedText type="smallBold" numberOfLines={2} style={styles.flex}>
                Sharing your location with {sharingWith}
              </ThemedText>
            </View>
            <Pressable
              onPress={() => void sharing.stopEverywhere()}
              accessibilityRole="button"
              accessibilityLabel="Stop sharing with everyone"
              hitSlop={8}
              style={({ pressed }) => [styles.stopPill, { backgroundColor: theme.surfaceRaised, opacity: pressed ? 0.6 : 1 }]}>
              <ThemedText type="smallBold" themeColor="dangerText">
                Stop
              </ThemedText>
            </Pressable>
          </View>
        ) : null}

        {loading && !data ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" /> : null}

        {error && !data ? (
          <View style={styles.block}>
            <ThemedText themeColor="dangerText">{error}</ThemedText>
            <Button label="Try again" variant="secondary" onPress={() => void reload()} />
          </View>
        ) : null}

        {data && data.friendRequests > 0 ? (
          <Section>
            <Row
              title={data.friendRequests === 1 ? '1 friend request' : `${data.friendRequests} friend requests`}
              icon="person.badge.plus"
              onPress={() => router.push('/friends')}
            />
          </Section>
        ) : null}

        {data && data.invites.length > 0 ? (
          <Section title="Invites">
            {data.invites.map((i) => (
              <Row
                key={i.id}
                title={inviteTitle(i)}
                subtitle={inviteSubtitle(i)}
                icon={i.status === 'awaiting_host' ? 'hourglass' : 'envelope.fill'}
                onPress={() => openNight(i.sessionId)}
                accessibilityHint={i.status === 'pending' ? 'Opens the invite to accept or decline' : 'Opens the night'}
              />
            ))}
          </Section>
        ) : null}

        {data && data.nights.length > 0 ? (
          <Section title="Your nights">
            {data.nights.map((n) => (
              <Row
                key={n.id}
                title={n.plan.title}
                subtitle={nightSubtitle(n)}
                detail={isManager(n.myRole) ? roleLabel(n.myRole) : undefined}
                leading={
                  n.status === 'active' ? (
                    <Icon name="moon.stars.fill" color="success" />
                  ) : (
                    <Avatar name={n.plan.title} />
                  )
                }
                onPress={() => openNight(n.id)}
              />
            ))}
          </Section>
        ) : null}

        {empty ? (
          <View style={styles.empty}>
            <Icon name="moon.stars.fill" size={48} color="primaryText" />
            <ThemedText type="heading" accessibilityRole="header" style={styles.center}>
              Going out?
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.center}>
              Plan a night out and invite your people, or join one with a code from a friend. Up to 10 people per
              night.
            </ThemedText>
            <View style={styles.emptyActions}>{actions}</View>
          </View>
        ) : null}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  headerButtons: { flexDirection: 'row', gap: Spacing.two },
  sharingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    paddingVertical: Spacing.two,
    borderRadius: Radius.lg,
    minHeight: TapTarget,
  },
  sharingText: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  stopPill: { minHeight: TapTarget - 16, paddingHorizontal: Spacing.three, borderRadius: Radius.pill, justifyContent: 'center' },
  sosPill: { minHeight: TapTarget - 16, paddingHorizontal: Spacing.three, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  headerButton: { minWidth: TapTarget - 12, minHeight: TapTarget - 12, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 4, right: 2, width: 10, height: 10, borderRadius: 5 },
  block: { gap: Spacing.three },
  flex: { flex: 1 },
  card: { gap: Spacing.three, padding: Spacing.three, borderRadius: Radius.lg },
  cardHeader: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  empty: { alignItems: 'center', gap: Spacing.three, paddingTop: Spacing.five },
  emptyActions: { alignSelf: 'stretch', gap: Spacing.three, paddingTop: Spacing.three },
  center: { textAlign: 'center' },
});
