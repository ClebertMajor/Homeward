// Web preview stand-in: maps don't run in the browser preview (dev only, see CLAUDE.md).
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type MapPerson = {
  userId: string;
  name: string;
  latitude: number;
  longitude: number;
  recordedAt: string;
  isMe: boolean;
};

export function SharedMap({ people }: { people: MapPerson[] }) {
  const theme = useTheme();
  if (people.length === 0) return null;
  return (
    <View style={[styles.frame, { backgroundColor: theme.surface }]}>
      <ThemedText themeColor="textSecondary">
        Map preview isn’t available in the browser. {people.length} {people.length === 1 ? 'person is' : 'people are'}{' '}
        sharing.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { padding: Spacing.four, borderRadius: Radius.lg },
});
