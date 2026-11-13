// Web preview stand-in: maps don't run in the browser preview (dev only, see CLAUDE.md).
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type MapPerson = {
  userId: string;
  name: string;
  latitude: number;
  longitude: number;
  recordedAt: string;
  isMe: boolean;
};

type Props = {
  people: MapPerson[];
  fallback: { latitude: number; longitude: number };
  padding: { top: number; bottom: number };
  notice?: string;
  focus?: { userId: string; at: number } | null;
};

export function NightMap({ people, padding, notice }: Props) {
  const theme = useTheme();
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.surfaceRaised, paddingTop: padding.top + Spacing.four }]}>
      <ThemedText themeColor="textSecondary" style={styles.center}>
        Map preview isn’t available in the browser.{' '}
        {notice ?? `${people.length} ${people.length === 1 ? 'person is' : 'people are'} sharing.`}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center', paddingHorizontal: Spacing.four },
});
