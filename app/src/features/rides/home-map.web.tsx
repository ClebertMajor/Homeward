// Web preview stand-in: maps don't run in the browser preview (dev only, see CLAUDE.md).
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { Point } from './links';

type Props = { value: Point; onChange: (center: Point) => void; recenterKey: number };

export function HomeMap({ value }: Props) {
  const theme = useTheme();
  return (
    <View style={[styles.wrap, { backgroundColor: theme.surfaceRaised }]}>
      <ThemedText themeColor="textSecondary" style={styles.center}>
        The map isn’t available in the browser preview. Pin: {value.latitude.toFixed(5)}, {value.longitude.toFixed(5)}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', padding: Spacing.four },
  center: { textAlign: 'center' },
});
