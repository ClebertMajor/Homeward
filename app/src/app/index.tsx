import { router, Stack } from 'expo-router';
import { useCallback } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Avatar, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { useLocationSharing } from '@/features/location/location-sharing-provider';
import { memberCountLabel, roleLabel } from '@/features/groups/format';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services';

export default function GroupsScreen() {
  const theme = useTheme();
  const { profile } = useAuth();
  const sharing = useLocationSharing();
  const load = useCallback(async () => {
    const list = await api.groups.listMine();
    const active = await api.sessions.activeGroupIds(list.map((g) => g.id));
    return list.map((g) => ({ ...g, outNow: active.has(g.id) }));
  }, []);
  const { data: groups, error, loading, reload } = useFocusLoad(load);

  const actions = (
    <>
      <Button label="Create a group" icon="plus" onPress={() => router.push('/groups/new')} />
      <Button label="Join with a code" icon="person.badge.plus" variant="secondary" onPress={() => router.push('/groups/join')} />
    </>
  );

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable
              onPress={() => router.push('/settings')}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              hitSlop={12}
              style={styles.headerButton}>
              <Icon name="gearshape" color="primaryText" size={24} />
            </Pressable>
          ),
        }}
      />
      <Screen hasHeader onRefresh={reload} footer={groups && groups.length > 0 ? actions : undefined}>
        {profile ? (
          <ThemedText themeColor="textSecondary">Hey {profile.display_name}.</ThemedText>
        ) : null}

        {sharing.sharingSessionIds.length > 0 ? (
          <View style={[styles.sharing, { backgroundColor: theme.surface }]}>
            <View style={styles.sharingHeader} accessible accessibilityLabel="You’re sharing your location with people in tonight’s night out.">
              <Icon name="location.fill" color="success" />
              <ThemedText type="defaultBold" style={styles.flex}>
                You’re sharing your location with people in tonight’s night out.
              </ThemedText>
            </View>
            <Button
              label="Stop sharing with everyone"
              icon="location.slash.fill"
              variant="dangerQuiet"
              onPress={() => void sharing.stopEverywhere()}
            />
          </View>
        ) : null}

        {loading && !groups ? (
          <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading your groups" />
        ) : null}

        {error && !groups ? (
          <View style={styles.block}>
            <ThemedText themeColor="dangerText">{error}</ThemedText>
            <Button label="Try again" variant="secondary" onPress={() => void reload()} />
          </View>
        ) : null}

        {groups && groups.length === 0 ? (
          <View style={styles.empty}>
            <Icon name="person.3.fill" size={48} color="primaryText" />
            <ThemedText type="heading" accessibilityRole="header" style={styles.center}>
              Start with your people
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.center}>
              Make a group for the friends you go out with, or join one with a code from a friend. Up to 10
              people per group.
            </ThemedText>
            <View style={styles.emptyActions}>{actions}</View>
          </View>
        ) : null}

        {groups && groups.length > 0 ? (
          <Section>
            {groups.map((g) => (
              <Row
                key={g.id}
                title={g.name}
                subtitle={memberCountLabel(g.memberCount)}
                detail={g.outNow ? 'Out now' : g.myRole === 'member' ? undefined : roleLabel(g.myRole)}
                leading={<Avatar name={g.name} />}
                onPress={() => router.push({ pathname: '/groups/[id]', params: { id: g.id } })}
                accessibilityHint="Opens the group"
              />
            ))}
          </Section>
        ) : null}
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  headerButton: { minWidth: TapTarget - 12, minHeight: TapTarget - 12, alignItems: 'center', justifyContent: 'center' },
  block: { gap: Spacing.three },
  empty: { alignItems: 'center', gap: Spacing.three, paddingTop: Spacing.five },
  emptyActions: { alignSelf: 'stretch', gap: Spacing.three, paddingTop: Spacing.three },
  center: { textAlign: 'center' },
  flex: { flex: 1 },
  sharing: { gap: Spacing.three, padding: Spacing.three, borderRadius: Radius.lg },
  sharingHeader: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
});
