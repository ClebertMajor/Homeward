// Night tab: the night you're out on (or the next one), at a glance — who's checked in,
// a quick "I'm OK", the map, a ride home, and help. The full night screen (map, sharing,
// check-in settings, host tools) stays at /sessions/[id].
import { router, useFocusEffect } from 'expo-router';
import type { SymbolViewProps } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { HeroCard, StatusDot } from '@/components/brand';
import { Button } from '@/components/button';
import { confirm } from '@/components/choose';
import { Icon } from '@/components/icon';
import { Avatar, IconTile, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { checkInTone, groupCheckInTitle, isDueSoon, myCountdown, personCheckInLabel } from '@/features/checkins/format';
import { syncReminder } from '@/features/checkins/reminders';
import { formatAge, REFRESH_INTERVAL_MS } from '@/features/location/sharing';
import { MAX_PEOPLE, nightActions } from '@/features/nights/format';
import { formatTime, formatWhen } from '@/features/plans/format';
import { getHome } from '@/features/rides/get-home-button';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type SessionParticipant } from '@/services';

function openNight(id: string) {
  router.push({ pathname: '/sessions/[id]', params: { id } });
}

function personLine(p: SessionParticipant, live: boolean): string {
  if (!live) return p.role === 'host' ? 'Host' : p.role === 'cohost' ? 'Co-host' : 'Going';
  if (p.headingHome) {
    return p.headingHome.stage >= 2
      ? `Not home yet (expected ${formatTime(p.headingHome.eta)})`
      : `Heading home, home by ${formatTime(p.headingHome.eta)}`;
  }
  return personCheckInLabel(p.checkIn);
}

function ActionRow({
  title,
  subtitle,
  icon,
  urgent,
  onPress,
  accessibilityHint,
}: {
  title: string;
  subtitle: string;
  icon: SymbolViewProps['name'];
  urgent?: boolean;
  onPress: () => void;
  accessibilityHint?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        styles.action,
        {
          backgroundColor: urgent ? theme.dangerBg : theme.surface,
          borderColor: urgent ? theme.dangerBg : theme.border,
          opacity: pressed ? 0.75 : 1,
        },
      ]}>
      <IconTile name={icon} tone={urgent ? 'danger' : 'brand'} />
      <View style={styles.flex}>
        <ThemedText type="defaultBold" themeColor={urgent ? 'dangerText' : 'text'}>
          {title}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {subtitle}
        </ThemedText>
      </View>
      <Icon name="chevron.right" size={16} color="textSecondary" />
    </Pressable>
  );
}

export default function NightTab() {
  const theme = useTheme();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const nights = await api.sessions.listMine();
    // listMine is live first, then soonest.
    const night = nights.find((n) => n.status === 'active') ?? nights.find((n) => n.status === 'scheduled') ?? null;
    if (!night) return { night: null, participants: [], openSos: [] };
    const [participants, openSos] = await Promise.all([
      api.sessions.listParticipants(night.id),
      // An SOS must never stop the night from loading.
      night.status === 'active' ? api.sos.listOpen(night.id).catch(() => []) : Promise.resolve([]),
    ]);
    return { night, participants, openSos };
  }, []);
  const { data, error, loading, reload } = useFocusLoad(load);

  const live = data?.night?.status === 'active';
  useFocusEffect(
    useCallback(() => {
      if (!live) return;
      const timer = setInterval(() => void reload(), REFRESH_INTERVAL_MS);
      return () => clearInterval(timer);
    }, [live, reload]),
  );

  if (!data) {
    return (
      <Screen sky inTabs hasHeader>
        {loading ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" /> : null}
        {error ? (
          <View style={styles.block}>
            <ThemedText themeColor="dangerText">{error}</ThemedText>
            <Button label="Try again" variant="secondary" onPress={() => void reload()} />
          </View>
        ) : null}
      </Screen>
    );
  }

  const { night, participants, openSos } = data;

  if (!night) {
    return (
      <Screen sky inTabs hasHeader centered onRefresh={reload}>
        <View style={styles.empty}>
          <View style={[styles.emptyHalo, { backgroundColor: theme.primarySoft }]}>
            <IconTile name="person.2.fill" size={52} />
          </View>
          <ThemedText type="heading" accessibilityRole="header" style={styles.center}>
            Nothing planned
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.center}>
            Plan a night or join one with a code.
          </ThemedText>
          <View style={styles.emptyActions}>
            <Button label="Plan a night out" icon="plus" onPress={() => router.push('/plans/new')} />
            <Button label="Join with a code" icon="ticket" variant="secondary" onPress={() => router.push('/join')} />
          </View>
        </View>
      </Screen>
    );
  }

  const me = participants.find((p) => p.userId === user?.id) ?? null;
  const can = nightActions(night.status, me?.role ?? null);
  const nightId = night.id;
  const others = participants.filter((p) => p.userId !== user?.id);
  const ordered = me ? [me, ...others] : others;
  const dueNow = live && me !== null && me.checkIn.enabled && !me.headingHome && isDueSoon(me.checkIn);

  /** Runs a night action, shows any error, then refreshes. */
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

  async function checkIn() {
    setBusy(true);
    try {
      const next = await api.checkIns.checkIn(nightId);
      await syncReminder({ sessionId: nightId, title: night?.plan.title ?? '', dueAt: next.toISOString() });
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      setBusy(false);
      void reload();
    }
  }

  const heroSubtitle = live
    ? me?.headingHome
      ? `You’re heading home. Home by ${formatTime(me.headingHome.eta)}.`
      : me
        ? myCountdown(me.checkIn)
        : ''
    : `Planned for ${formatWhen(night.plan.starts_at)}${night.plan.place_name ? ` at ${night.plan.place_name}` : ''}.`;

  return (
    <Screen sky inTabs hasHeader onRefresh={reload}>
      <View style={styles.titleRow}>
        <View style={styles.flex}>
          <ThemedText type="eyebrow" themeColor="primaryText">
            {live ? 'Tonight' : 'Up next'}
          </ThemedText>
          <ThemedText type="title" accessibilityRole="header" numberOfLines={2}>
            {night.plan.title}
          </ThemedText>
        </View>
        {can.canInvite && participants.length < MAX_PEOPLE ? (
          <Pressable
            onPress={() => router.push({ pathname: '/invite/[id]', params: { id: nightId } })}
            accessibilityRole="button"
            accessibilityLabel="Invite people"
            hitSlop={8}
            style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.6 : 1 }]}>
            <Icon name="plus" size={26} color="text" />
          </Pressable>
        ) : null}
      </View>

      {openSos.map((a) => {
        const mine = a.userId === user?.id;
        return (
          <Pressable
            key={a.id}
            onPress={() => router.push({ pathname: '/sos/[id]', params: { id: a.id } })}
            accessibilityRole="button"
            accessibilityLabel={`${mine ? 'Your SOS is on' : `${a.displayName} sent an SOS`}, ${formatAge(a.createdAt)}`}
            accessibilityHint={mine ? 'Opens your SOS' : 'See where they are and reply'}
            style={({ pressed }) => [styles.sos, { backgroundColor: theme.danger, opacity: pressed ? 0.85 : 1 }]}>
            <Icon name="sos" size={28} color="onDanger" />
            <View style={styles.flex}>
              <ThemedText type="heading" themeColor="onDanger">
                {mine ? 'Your SOS is on' : `${a.displayName} sent an SOS`}
              </ThemedText>
              <ThemedText themeColor="onDanger">
                {formatAge(a.createdAt)} · {mine ? 'Open it' : 'See where they are and reply'}
              </ThemedText>
            </View>
            <Icon name="chevron.right" size={16} color="onDanger" />
          </Pressable>
        );
      })}

      <HeroCard
        eyebrow={live ? 'Group active' : 'Planned'}
        title={live ? groupCheckInTitle(participants) : `${participants.length} going`}
        subtitle={heroSubtitle}>
        {dueNow ? (
          <Button label="Check in now" icon="checkmark" variant="inverse" busy={busy} onPress={() => void checkIn()} accessibilityHint="Tells your night you’re OK and resets your timer" />
        ) : (
          <Button
            label={live ? 'Open the night' : 'See the plan'}
            icon={live ? 'map' : 'calendar'}
            variant="inverse"
            onPress={() => openNight(nightId)}
          />
        )}
      </HeroCard>

      <Section>
        {ordered.map((p) => {
          const isMe = p.userId === user?.id;
          const line = personLine(p, live);
          const tone = !live
            ? 'off'
            : p.headingHome && p.headingHome.stage >= 2
              ? 'danger'
              : checkInTone(p.checkIn);
          return (
            <View key={p.userId} style={styles.person} accessible accessibilityLabel={`${isMe ? 'You' : p.displayName}, ${line}`}>
              <Avatar name={p.displayName} size={44} color={p.avatarColor} photoUrl={p.photoUrl} />
              <View style={styles.flex}>
                <ThemedText type="defaultBold">{isMe ? 'You' : p.displayName}</ThemedText>
                <ThemedText type="small" themeColor={tone === 'danger' ? 'dangerText' : 'textSecondary'}>
                  {line}
                </ThemedText>
              </View>
              {live ? <StatusDot tone={tone} /> : null}
            </View>
          );
        })}
      </Section>

      <View style={styles.block}>
        <ActionRow
          title={live ? 'Group location' : 'Night details'}
          subtitle={live ? 'See where everyone is' : 'People and invites'}
          icon={live ? 'mappin.and.ellipse' : 'list.bullet'}
          onPress={() => openNight(nightId)}
        />
        <ActionRow
          title="Get home safely"
          subtitle="Uber or Lyft"
          icon="car.fill"
          onPress={() => void getHome()}
          accessibilityHint="Opens Uber or Lyft with your Home as the destination"
        />
        <ActionRow
          title="Get help now"
          subtitle="SOS, 911, campus police"
          icon="exclamationmark.triangle.fill"
          urgent
          onPress={() => router.push('/sos')}
        />
      </View>

      {can.canCancel || can.canEnd || (can.canLeave && !live) ? (
        <Section>
          {can.canCancel ? (
            <Row
              title="Cancel plan"
              icon="xmark.circle"
              destructive
              onPress={() =>
                confirm('Cancel this plan?', 'It’s canceled for everyone.', 'Cancel plan', () =>
                  void run(() => api.sessions.cancel(nightId)),
                )
              }
            />
          ) : null}
          {can.canEnd ? (
            <Row
              title="End the night for everyone"
              icon="stop.circle"
              destructive
              onPress={() =>
                confirm('End the night for everyone?', 'Sharing stops and locations are deleted.', 'End night', () =>
                  void run(() => api.sessions.end(nightId)),
                )
              }
            />
          ) : null}
          {can.canLeave && !live && !can.canCancel ? (
            <Row
              title="Can’t make it"
              icon="rectangle.portrait.and.arrow.right"
              destructive
              onPress={() =>
                confirm('Can’t make it?', 'You’ll be taken off this plan.', 'Leave', () =>
                  void run(() => api.sessions.leave(nightId)),
                )
              }
            />
          ) : null}
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  block: { gap: Spacing.three },
  center: { textAlign: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.three },
  iconButton: { width: TapTarget - 12, height: TapTarget - 12, alignItems: 'center', justifyContent: 'center' },
  sos: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
    borderRadius: Radius.lg,
    minHeight: TapTarget + 16,
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    minHeight: TapTarget + 8,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    minHeight: TapTarget + 16,
  },
  empty: { alignItems: 'center', gap: Spacing.three },
  emptyHalo: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center' },
  emptyActions: { alignSelf: 'stretch', gap: Spacing.three, paddingTop: Spacing.three },
});
