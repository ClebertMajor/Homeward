import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Avatar, IconTile, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { syncAllReminders } from '@/features/checkins/reminders';
import { useLocationSharing } from '@/features/location/location-sharing-provider';
import { NightCard } from '@/features/nights/night-card';
import { formatWhen } from '@/features/plans/format';
import { GetHomeButton } from '@/features/rides/get-home-button';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, type InviteForMe } from '@/services';

/** Re-check for new invites and requests while the home screen is open. */
const POLL_MS = 30_000;

function openNight(id: string) {
  router.push({ pathname: '/sessions/[id]', params: { id } });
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
  const today = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <Screen sky inTabs hasHeader onRefresh={reload} footer={data && !empty ? actions : undefined}>
      <View style={styles.greeting}>
        <View style={styles.flex}>
          <ThemedText type="eyebrow" themeColor="textSecondary">
            {today}
          </ThemedText>
          <ThemedText type="title" accessibilityRole="header">
            {profile ? `Hey, ${profile.display_name}.` : 'Hey there.'}
          </ThemedText>
        </View>
        {profile ? <Avatar name={profile.display_name} size={44} /> : null}
      </View>

      {sharing.sharingSessionIds.length > 0 ? (
        // Slim bar: who can see you + one-tap stop (CLAUDE.md misuse rules).
        <View style={[styles.sharingBar, { backgroundColor: theme.primarySoft }]}>
          <View
            style={styles.sharingText}
            accessible
            accessibilityLabel={`You’re sharing your location with ${sharingWith}.`}>
            <Icon name="location.fill" size={20} color="primaryText" />
            <ThemedText type="smallBold" themeColor="primaryText" numberOfLines={2} style={styles.flex}>
              Sharing location with {sharingWith}
            </ThemedText>
          </View>
          <Pressable
            onPress={() => void sharing.stopEverywhere()}
            accessibilityRole="button"
            accessibilityLabel="Stop sharing with everyone"
            hitSlop={8}
            style={({ pressed }) => [styles.stopPill, { backgroundColor: theme.surface, opacity: pressed ? 0.6 : 1 }]}>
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
        <Section title="Invitations">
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
        <View style={styles.block}>
          <View>
            <ThemedText type="heading" accessibilityRole="header">
              Coming up
            </ThemedText>
          </View>
          {data.nights.map((n) => (
            <NightCard key={n.id} night={n} onPress={() => openNight(n.id)} />
          ))}
        </View>
      ) : null}

      {empty ? (
        <View style={styles.empty}>
          <IconTile name="moon.stars.fill" size={72} />
          <ThemedText type="heading" accessibilityRole="header" style={styles.center}>
            Going out?
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.center}>
            Plan a night or join one with a code.
          </ThemedText>
          <View style={styles.emptyActions}>{actions}</View>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  greeting: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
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
  block: { gap: Spacing.three },
  flex: { flex: 1 },
  empty: { alignItems: 'center', gap: Spacing.three, paddingTop: Spacing.five },
  emptyActions: { alignSelf: 'stretch', gap: Spacing.three, paddingTop: Spacing.three },
  center: { textAlign: 'center' },
});
