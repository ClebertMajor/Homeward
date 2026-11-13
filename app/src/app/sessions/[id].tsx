import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { confirm } from '@/components/choose';
import { Icon } from '@/components/icon';
import { Avatar, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { endReasonLabel, formatTime, formatWhen, sessionActions } from '@/features/plans/format';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError } from '@/services';

export default function SessionScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const session = await api.sessions.get(id);
    if (!session) return null;
    const [participants, members] = await Promise.all([
      api.sessions.listParticipants(id),
      api.groups.listMembers(session.group_id),
    ]);
    const myRole = members.find((m) => m.userId === user?.id)?.role ?? null;
    return { session, participants, myRole };
  }, [id, user?.id]);
  const { data, error, loading, reload } = useFocusLoad(load);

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
        <ThemedText type="heading">This plan isn’t available anymore.</ThemedText>
        <Button label="Go back" onPress={() => router.back()} />
      </Screen>
    );
  }

  const { session, participants, myRole } = data;
  const sessionId = session.id;
  const amIn = participants.some((p) => p.userId === user?.id);
  const can = sessionActions(session, myRole, user?.id ?? null, amIn);
  const { plan } = session;

  const status = (() => {
    switch (session.status) {
      case 'active':
        return {
          icon: 'moon.stars.fill' as const,
          color: 'success' as const,
          title: 'Out now',
          detail: `Started ${formatTime(session.started_at ?? plan.starts_at)}. Ends on its own around ${formatTime(
            session.auto_end_at ?? plan.expected_end_at,
          )} if nobody ends it.`,
        };
      case 'scheduled':
        return {
          icon: 'calendar' as const,
          color: 'primaryText' as const,
          title: `Planned for ${formatWhen(plan.starts_at)}`,
          detail: 'Nothing is live yet. Tap Start when you head out.',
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

  return (
    <>
      <Stack.Screen options={{ title: plan.title }} />
      <Screen
        hasHeader
        onRefresh={reload}
        footer={
          can.canStart || can.canJoin || can.canLeave ? (
            <>
              {can.canStart ? (
                <Button
                  label="Start now"
                  icon="moon.stars.fill"
                  onPress={() => void run('start', () => api.sessions.start(sessionId))}
                  busy={busy === 'start'}
                />
              ) : null}
              {can.canJoin ? (
                <Button label="I’m in" icon="hand.raised.fill" onPress={() => void run('join', () => api.sessions.join(sessionId))} busy={busy === 'join'} />
              ) : null}
              {can.canLeave ? (
                <Button
                  label="I’m heading home"
                  variant="secondary"
                  icon="house.fill"
                  onPress={() =>
                    confirm(
                      'Leave tonight?',
                      participants.length <= 1
                        ? 'You’re the last one in, so the night will end.'
                        : 'You’ll leave this night out. Everyone else stays in.',
                      'Leave',
                      () => void run('leave', () => api.sessions.leave(sessionId)),
                    )
                  }
                  busy={busy === 'leave'}
                />
              ) : null}
            </>
          ) : undefined
        }>
        <View
          accessible
          accessibilityLabel={`${status.title}. ${status.detail}`}
          style={[styles.status, { backgroundColor: theme.surface }]}>
          <Icon name={status.icon} size={28} color={status.color} />
          <View style={styles.flex}>
            <ThemedText type="heading">{status.title}</ThemedText>
            {status.detail ? <ThemedText themeColor="textSecondary">{status.detail}</ThemedText> : null}
          </View>
        </View>

        <Section title="The plan">
          {plan.place_name ? <Row title="Where" subtitle={plan.place_name} icon="mappin.and.ellipse" /> : null}
          <Row title="Starts" subtitle={formatWhen(plan.starts_at)} icon="clock" />
          <Row title="Home by about" subtitle={formatWhen(plan.expected_end_at)} icon="house" />
        </Section>

        {session.status === 'active' ? (
          <Section
            title={participants.length === 1 ? '1 person in' : `${participants.length} people in`}
            footer="Check-ins and location sharing come in a later update.">
            {participants.map((p) => (
              <Row
                key={p.userId}
                title={p.userId === user?.id ? `${p.displayName} (you)` : p.displayName}
                subtitle={`Joined ${formatTime(p.joinedAt)}`}
                leading={<Avatar name={p.displayName} />}
              />
            ))}
          </Section>
        ) : null}

        {can.canEnd || can.canCancel ? (
          <Section>
            {can.canEnd ? (
              <Row
                title="End the night for everyone"
                icon="stop.circle"
                destructive
                onPress={() =>
                  confirm('End the night for everyone?', 'This ends it for the whole group.', 'End night', () =>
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
                  confirm('Cancel this plan?', 'It’ll be removed for everyone in the group.', 'Cancel plan', () =>
                    void run('cancel', () => api.sessions.cancel(sessionId), () => router.back()),
                  )
                }
              />
            ) : null}
          </Section>
        ) : null}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: Spacing.one },
  status: { flexDirection: 'row', gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg, alignItems: 'flex-start' },
});
