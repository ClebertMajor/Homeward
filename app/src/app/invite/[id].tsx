// Invite people to a night out: your personal code to share, and friends to pick.
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/features/auth/auth-provider';
import { isManager, MAX_PEOPLE } from '@/features/nights/format';
import { InviteCodeCard } from '@/features/nights/invite-card';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError } from '@/services';

export default function InviteFriendsScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [friends, participants, invites, session, code] = await Promise.all([
      api.friends.overview(),
      api.sessions.listParticipants(id),
      api.invites.listForNight(id),
      api.sessions.get(id),
      api.invites.myCode(id),
    ]);
    const inNight = new Set(participants.map((p) => p.userId));
    const invited = new Set(invites.map((i) => i.invitee.userId));
    const myRole = participants.find((p) => p.userId === user?.id)?.role ?? null;
    return {
      friends: friends.friends,
      inNight,
      invited,
      myRole,
      spots: MAX_PEOPLE - participants.length,
      title: session?.plan.title ?? 'tonight',
      code,
    };
  }, [id, user?.id]);
  const { data, error, loading, reload } = useFocusLoad(load);

  function toggle(userId: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  async function send() {
    if (!data) return;
    setBusy(true);
    try {
      await api.invites.inviteFriends(id, [...selected]);
      if (!isManager(data.myRole)) {
        Alert.alert('Sent to the host', 'The host or a co-host needs to OK your invites before your friends see them.');
      }
      router.back();
    } catch (e) {
      Alert.alert('Couldn’t send invites', toApiError(e).message);
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <Screen hasHeader>
        {loading ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading friends" /> : null}
        {error ? (
          <>
            <ThemedText themeColor="dangerText">{error}</ThemedText>
            <Button label="Try again" variant="secondary" onPress={() => void reload()} />
          </>
        ) : null}
      </Screen>
    );
  }

  const count = selected.size;
  return (
    <Screen
      hasHeader
      footer={
        data.friends.length > 0 ? (
          <Button
            label={count === 0 ? 'Pick friends to invite' : count === 1 ? 'Invite 1 friend' : `Invite ${count} friends`}
            onPress={() => void send()}
            busy={busy}
            disabled={count === 0}
          />
        ) : undefined
      }>
      {data.code && data.myRole && data.spots > 0 ? (
        <InviteCodeCard title={data.title} myRole={data.myRole} code={data.code} />
      ) : null}

      <ThemedText type="heading" accessibilityRole="header">
        Invite friends
      </ThemedText>
      <ThemedText themeColor="textSecondary">
        {isManager(data.myRole)
          ? 'Your friends get the invite right away and can say yes or no.'
          : 'The host or a co-host OKs your invites first, then your friends can say yes or no.'}{' '}
        {data.spots > 0 ? `${data.spots} ${data.spots === 1 ? 'spot' : 'spots'} left.` : 'This night is full.'}
      </ThemedText>

      {data.friends.length === 0 ? (
        <ThemedText themeColor="textSecondary">
          No friends yet. Share your code instead, and add people as friends after a night out together.
        </ThemedText>
      ) : (
        <Section>
          {data.friends.map((f) => {
            const already = data.inNight.has(f.userId) ? 'Already in' : data.invited.has(f.userId) ? 'Invited' : null;
            const on = selected.has(f.userId);
            return (
              <Row
                key={f.userId}
                title={f.displayName}
                detail={already ?? (on ? 'Selected' : undefined)}
                leading={
                  <Icon
                    name={already ? 'checkmark.circle' : on ? 'checkmark.circle.fill' : 'circle'}
                    color={already ? 'textSecondary' : on ? 'primaryText' : 'textSecondary'}
                  />
                }
                onPress={already ? undefined : () => toggle(f.userId)}
                accessibilityHint={on ? 'Tap to unselect' : 'Tap to select'}
              />
            );
          })}
        </Section>
      )}
    </Screen>
  );
}
