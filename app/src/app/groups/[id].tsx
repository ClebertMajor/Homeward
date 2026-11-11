import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Share, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { choose, confirm, type Choice } from '@/components/choose';
import { Avatar, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { AppInfo } from '@/config/app-info';
import { useAuth } from '@/features/auth/auth-provider';
import {
  canManageInvites,
  displayInviteCode,
  expiresLabel,
  MAX_GROUP_MEMBERS,
  memberActions,
  roleLabel,
  spokenInviteCode,
} from '@/features/groups/format';
import { formatTime, formatWhen } from '@/features/plans/format';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type GroupMember } from '@/services';

export default function GroupScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [group, members, sessions] = await Promise.all([
      api.groups.get(id),
      api.groups.listMembers(id),
      api.sessions.listOpen(id),
    ]);
    const myRole = members.find((m) => m.userId === user?.id)?.role ?? null;
    const invites = myRole && canManageInvites(myRole) ? await api.groups.listActiveInvites(id) : [];
    return { group, members, myRole, invite: invites[0] ?? null, sessions };
  }, [id, user?.id]);
  const { data, error, loading, reload } = useFocusLoad(load);

  /** Runs an action with a busy label, shows a friendly error, then refreshes. */
  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    try {
      await action();
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      setBusy(null);
      void reload();
    }
  }

  if (!data) {
    return (
      <Screen hasHeader>
        {loading ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading group" /> : null}
        {error ? (
          <>
            <ThemedText themeColor="dangerText">{error}</ThemedText>
            <Button label="Try again" variant="secondary" onPress={() => void reload()} />
          </>
        ) : null}
      </Screen>
    );
  }

  const { group, members, myRole, invite, sessions } = data;
  const activeSession = sessions.find((s) => s.status === 'active');
  const upcoming = sessions.filter((s) => s.status === 'scheduled');
  if (!group || !myRole) {
    // Removed from the group, or it no longer exists.
    return (
      <Screen hasHeader>
        <ThemedText type="heading">You’re not in this group anymore.</ThemedText>
        <Button label="Back to your groups" onPress={() => router.back()} />
      </Screen>
    );
  }

  const groupId = group.id;
  const groupName = group.name;
  const isManager = canManageInvites(myRole);
  const full = members.length >= MAX_GROUP_MEMBERS;

  function shareInvite(code: string) {
    void Share.share({
      message: `Join my group "${groupName}" on ${AppInfo.displayName}. Invite code: ${displayInviteCode(code)} (expires in 7 days)`,
    });
  }

  function newCode() {
    void run('invite', async () => {
      if (invite) await api.groups.revokeInvite(invite.id);
      await api.groups.createInvite(groupId);
    });
  }

  function renameGroup() {
    if (Platform.OS !== 'ios') return;
    Alert.prompt(
      'Rename group',
      undefined,
      (name) => {
        if (name.trim()) void run('rename', () => api.groups.rename(groupId, name));
      },
      'plain-text',
      groupName,
    );
  }

  function openMember(m: GroupMember) {
    if (!myRole) return;
    const isMe = m.userId === user?.id;
    const { canChangeRole, canRemove } = memberActions(myRole, m.role, isMe);
    const choices: Choice[] = [];
    if (canChangeRole && m.role === 'member') {
      choices.push({ label: 'Make admin', onPress: () => void run('member', () => api.groups.setRole(groupId, m.userId, 'admin')) });
    }
    if (canChangeRole && m.role === 'admin') {
      choices.push({ label: 'Make member', onPress: () => void run('member', () => api.groups.setRole(groupId, m.userId, 'member')) });
    }
    if (canRemove) {
      choices.push({
        label: `Remove ${m.displayName}`,
        destructive: true,
        onPress: () =>
          confirm(`Remove ${m.displayName}?`, 'They’ll lose access to this group right away.', 'Remove', () =>
            void run('member', () => api.groups.removeMember(groupId, m.userId)),
          ),
      });
    }
    if (choices.length > 0) choose(m.displayName, choices);
  }

  function leave() {
    const others = members.filter((m) => m.userId !== user?.id);
    let message = 'You’ll stop seeing this group right away. You can rejoin with a new invite code.';
    if (others.length === 0) {
      message = 'You’re the last one here, so the group will be deleted.';
    } else if (myRole === 'owner') {
      const next = [...others].sort((a, b) => Number(b.role === 'admin') - Number(a.role === 'admin'))[0];
      if (next) message = `${next.displayName} will become the owner. ${message}`;
    }
    confirm(`Leave ${groupName}?`, message, 'Leave', () => {
      setBusy('leave');
      api.groups.leave(groupId).then(
        () => router.back(),
        (e: unknown) => {
          setBusy(null);
          Alert.alert('Couldn’t leave', toApiError(e).message);
        },
      );
    });
  }

  return (
    <>
      <Stack.Screen options={{ title: groupName }} />
      <Screen hasHeader onRefresh={reload}>
        <ThemedText themeColor="textSecondary">
          {members.length} of {MAX_GROUP_MEMBERS} people · You’re {myRole === 'member' ? 'a member' : `the ${roleLabel(myRole).toLowerCase()}`}
        </ThemedText>

        <Section title="Tonight">
          {activeSession ? (
            <Row
              title={`Out now: ${activeSession.plan.title}`}
              subtitle={[activeSession.plan.place_name, `Started ${formatTime(activeSession.started_at ?? activeSession.plan.starts_at)}`]
                .filter(Boolean)
                .join(' · ')}
              icon="moon.stars.fill"
              onPress={() => router.push({ pathname: '/sessions/[id]', params: { id: activeSession.id } })}
              accessibilityHint="See who’s in, or join"
            />
          ) : null}
          {upcoming.map((s) => (
            <Row
              key={s.id}
              title={s.plan.title}
              subtitle={[formatWhen(s.plan.starts_at), s.plan.place_name].filter(Boolean).join(' · ')}
              icon="calendar"
              onPress={() => router.push({ pathname: '/sessions/[id]', params: { id: s.id } })}
            />
          ))}
          <Row
            title={activeSession || upcoming.length > 0 ? 'Plan another night' : 'Plan a night out'}
            icon="plus.circle.fill"
            onPress={() => router.push({ pathname: '/plans/new', params: { groupId } })}
          />
        </Section>

        {isManager ? (
          <Section
            title="Invite friends"
            footer={full ? 'This group is full. Remove someone before inviting more people.' : undefined}>
            {invite ? (
              <View style={styles.invite}>
                <View
                  accessible
                  accessibilityLabel={`Invite code ${spokenInviteCode(invite.code)}. ${expiresLabel(invite.expires_at)}`}
                  style={[styles.codeBox, { backgroundColor: theme.surfaceRaised }]}>
                  <ThemedText type="code" selectable>
                    {displayInviteCode(invite.code)}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {expiresLabel(invite.expires_at)}
                  </ThemedText>
                </View>
                <Button label="Share code" icon="square.and.arrow.up" onPress={() => shareInvite(invite.code)} disabled={full} />
                <View style={styles.pair}>
                  <View style={styles.flex}>
                    <Button label="New code" variant="secondary" onPress={newCode} busy={busy === 'invite'} />
                  </View>
                  <View style={styles.flex}>
                    <Button
                      label="Turn off"
                      variant="dangerQuiet"
                      onPress={() => void run('invite', () => api.groups.revokeInvite(invite.id))}
                      disabled={busy === 'invite'}
                      accessibilityHint="The current code stops working"
                    />
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.invite}>
                <ThemedText themeColor="textSecondary">
                  Create a code and send it to friends. It works for 7 days, and you can turn it off anytime.
                </ThemedText>
                <Button label="Create invite code" icon="ticket" onPress={newCode} busy={busy === 'invite'} disabled={full} />
              </View>
            )}
          </Section>
        ) : null}

        <Section title="People">
          {members.map((m) => {
            const isMe = m.userId === user?.id;
            const { canChangeRole, canRemove } = memberActions(myRole, m.role, isMe);
            return (
              <Row
                key={m.userId}
                title={isMe ? `${m.displayName} (you)` : m.displayName}
                detail={roleLabel(m.role)}
                leading={<Avatar name={m.displayName} />}
                onPress={canChangeRole || canRemove ? () => openMember(m) : undefined}
                accessibilityHint="Shows options for this person"
              />
            );
          })}
        </Section>

        <Section>
          {isManager && Platform.OS === 'ios' ? <Row title="Rename group" icon="pencil" onPress={renameGroup} /> : null}
          <Row title="Leave group" icon="rectangle.portrait.and.arrow.right" destructive onPress={leave} />
        </Section>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  invite: { padding: Spacing.three, gap: Spacing.three },
  codeBox: { borderRadius: Radius.md, paddingVertical: Spacing.four, alignItems: 'center', gap: Spacing.one },
  pair: { flexDirection: 'row', gap: Spacing.three },
});
