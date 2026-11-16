// Row of everyone in the night at the top of the sheet. Tapping someone who's sharing
// moves the map to them; tapping anyone else, or pressing and holding anyone, opens their
// options (status, add friend, roles, remove).
import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { ThemedText } from '@/components/themed-text';
import { Spacing, TapTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { LocationSharingState, SessionParticipant } from '@/services';

import { formatAge } from '../location/sharing';

type Props = {
  people: SessionParticipant[];
  myUserId: string | null;
  /** When each sharing person was last updated (absent = no point on the map). */
  lastSeen: Map<string, string>;
  live: boolean;
  onFocus: (userId: string) => void;
  /** Options for someone else (not you). */
  onOptions: (userId: string) => void;
};

function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join('') || '?'
  );
}

function statusLine(state: LocationSharingState, seen: string | undefined, live: boolean): string {
  if (!live) return 'In';
  if (state === 'sharing') return seen ? formatAge(seen) : 'Sharing';
  if (state === 'paused') return 'Paused';
  return 'Not sharing';
}

export function PeopleStrip({ people, myUserId, lastSeen, live, onFocus, onOptions }: Props) {
  const theme = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {people.map((p) => {
        const isMe = p.userId === myUserId;
        const seen = lastSeen.get(p.userId);
        const onMap = live && seen !== undefined;
        const overdue = live && (p.headingHome?.stage ?? 0) >= 2;
        const missed = (live && p.checkIn.stage >= 3) || overdue;
        const ring = missed ? theme.danger : !live ? theme.border : onMap ? (isMe ? theme.primary : theme.success) : theme.border;
        const name = isMe ? 'You' : p.displayName.split(/\s+/)[0] ?? p.displayName;
        const line = overdue
          ? 'Not home yet'
          : missed
            ? 'Missed check-in'
            : live && p.headingHome
              ? 'Heading home'
              : statusLine(p.locationSharing, seen, live);
        const options = isMe ? undefined : () => onOptions(p.userId);
        const press = onMap ? () => onFocus(p.userId) : options;
        return (
          <Pressable
            key={p.userId}
            onPress={press}
            onLongPress={options}
            disabled={!press}
            accessibilityRole={press ? 'button' : undefined}
            accessibilityLabel={`${isMe ? 'You' : p.displayName}, ${line}`}
            accessibilityHint={onMap ? 'Shows them on the map' : options ? 'Shows options for this person' : undefined}
            accessibilityActions={onMap && options ? [{ name: 'options', label: 'Options' }] : undefined}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === 'options') options?.();
            }}
            style={({ pressed }) => [styles.person, { opacity: pressed ? 0.7 : 1 }]}>
            <View style={[styles.avatar, { borderColor: ring, backgroundColor: theme.surfaceRaised }]}>
              <ThemedText type="smallBold" allowFontScaling={false}>
                {initials(p.displayName)}
              </ThemedText>
            </View>
            <ThemedText type="small" numberOfLines={1} style={styles.label}>
              {name}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={styles.label}>
              {line}
            </ThemedText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: Spacing.three, paddingVertical: Spacing.one },
  person: { alignItems: 'center', width: 72, minHeight: TapTarget, gap: 2 },
  avatar: { width: 52, height: 52, borderRadius: 26, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  label: { maxWidth: 72, textAlign: 'center' },
});
