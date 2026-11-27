// Top bar for the tab screens: the screen's title. SOS lives in the middle of the tab bar
// (see GlassTabBar), so it's still one tap away from every tab.
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function AppHeader({ title }: { title: string }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bar,
        // See-through so the sky shows behind it; the title keeps its own pill background.
        { paddingTop: insets.top + Spacing.two },
      ]}>
      <View style={[styles.titlePill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <ThemedText type="defaultBold" style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
    minHeight: TapTarget,
  },
  titlePill: {
    flexShrink: 1,
    minHeight: TapTarget - 16,
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
});
