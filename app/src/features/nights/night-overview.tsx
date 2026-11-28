// The night you're out on (or the next one), at a glance: who's checked in, a quick "I'm OK",
// the map, a ride home, and help. Shown on Home whenever you're in a night out. The full night
// screen (map, sharing, check-in settings, host tools) stays at /sessions/[id].
import { router } from 'expo-router';
import type { SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { HeroCard, StatusDot } from '@/components/brand';
import { Button } from '@/components/button';
import { confirm } from '@/components/choose';
import { Icon } from '@/components/icon';
import { Avatar, IconTile, Row, Section } from '@/components/list';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { checkInTone, groupCheckInTitle, isDueSoon, myCountdown, personCheckInLabel } from '@/features/checkins/format';
import { syncReminder } from '@/features/checkins/reminders';
import { formatAge } from '@/features/location/sharing';
import { MAX_PEOPLE, nightActions, roleLabel } from '@/features/nights/format';
import { formatTime, formatWhen } from '@/features/plans/format';
import { getHome } from '@/features/rides/get-home-button';
import { useTheme } from '@/hooks/use-theme';
import { myRide } from '@/features/drivers/format';
import { api, toApiError, type Car, type NightSummary, type SessionParticipant, type SosAlert } from '@/services';

/** The night Home focuses on: the live one, else the soonest planned one. */
export function currentNight(nights: NightSummary[]): NightSummary | null {
  // listMine is live first, then soonest.
  return nights.find((n) => n.status === 'active') ?? nights.find((n) => n.status === 'scheduled') ?? null;
}

function openNight(id: string) {
  router.push({ pathname: '/sessions/[id]', params: { id } });
}

function personLine(p: SessionParticipant, live: boolean): string {
  // The host/co-host tag sits next to the name, so the line just says they're going.
  if (!live) return 'Going';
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

/**
 * Right on Home when it matters: your driver is leaving and you're not in yet ("I'm in the
 * car"), or they left without you. Everything else about rides is on the night screen.
 */
function RideAlert({
  sessionId,
  cars,
  myUserId,
  busy,
  run,
}: {
  sessionId: string;
  cars: Car[];
  myUserId: string | null;
  busy: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const theme = useTheme();
  const ride = myRide(cars, myUserId);
  const waiting = ride.role === 'rider' && ride.car.status === 'leaving' && ride.rider.inCarAt === null;
  if (!waiting && ride.role !== 'left_behind') return null;
  const driver = ride.car.driver.displayName;
  return (
    <View style={[styles.ride, { backgroundColor: theme.surface, borderColor: theme.danger }]}>
      <View style={styles.rideText} accessible accessibilityRole="header">
        <Icon name="car.fill" size={26} color="dangerText" />
        <View style={styles.flex}>
          <ThemedText type="heading" themeColor="dangerText">
            {waiting ? `${driver} is leaving soon` : `${driver} left without you`}
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            {waiting ? 'Tap “I’m in the car” when you get in.' : 'Your night was told. Find another way home.'}
          </ThemedText>
        </View>
      </View>
      {waiting ? (
        <Button
          label="I’m in the car"
          icon="checkmark"
          busy={busy}
          onPress={() => void run(() => api.drivers.inTheCar(sessionId))}
          accessibilityHint={`Tells ${driver} you're in`}
        />
      ) : (
        <Button label="See other rides" variant="secondary" onPress={() => openNight(sessionId)} />
      )}
    </View>
  );
}

type Props = {
  night: NightSummary;
  participants: SessionParticipant[];
  openSos: SosAlert[];
  /** Designated drivers' cars (live nights). */
  cars: Car[];
  reload: () => Promise<unknown>;
};

export function NightOverview({ night, participants, openSos, cars, reload }: Props) {
  const theme = useTheme();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  const live = night.status === 'active';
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
      await syncReminder({ sessionId: nightId, title: night.plan.title, dueAt: next.toISOString() });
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
    <View style={styles.block}>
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

      <RideAlert sessionId={night.id} cars={cars} myUserId={user?.id ?? null} busy={busy} run={run} />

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
            accessibilityHint={live ? 'Map, location sharing and check-in settings' : undefined}
          />
        )}
      </HeroCard>

      <Section>
        {ordered.map((p) => {
          const isMe = p.userId === user?.id;
          const line = personLine(p, live);
          const tag = p.role === 'member' ? null : roleLabel(p.role);
          const tone = !live
            ? 'off'
            : p.headingHome && p.headingHome.stage >= 2
              ? 'danger'
              : checkInTone(p.checkIn);
          return (
            <View
              key={p.userId}
              style={styles.person}
              accessible
              accessibilityLabel={[isMe ? 'You' : p.displayName, tag, line].filter(Boolean).join(', ')}>
              <Avatar name={p.displayName} size={44} color={p.avatarColor} photoUrl={p.photoUrl} />
              <View style={styles.flex}>
                <View style={styles.nameRow}>
                  <ThemedText type="defaultBold" style={styles.shrink} numberOfLines={1}>
                    {isMe ? 'You' : p.displayName}
                  </ThemedText>
                  {tag ? (
                    <View style={[styles.roleTag, { backgroundColor: theme.primarySoft }]}>
                      <ThemedText type="smallBold" themeColor="primaryText">
                        {tag}
                      </ThemedText>
                    </View>
                  ) : null}
                </View>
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
        {/* Live nights open the map from the green card's "Open the night". */}
        {!live ? (
          <ActionRow title="Night details" subtitle="People and invites" icon="list.bullet" onPress={() => openNight(nightId)} />
        ) : null}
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
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  block: { gap: Spacing.three },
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
  ride: { gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg, borderWidth: 2 },
  rideText: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  shrink: { flexShrink: 1 },
  roleTag: { paddingHorizontal: Spacing.two, paddingVertical: 2, borderRadius: Radius.pill },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1,
    minHeight: TapTarget + 16,
  },
});
