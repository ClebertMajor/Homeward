// Top bar for the tab screens: the screen's title on the left, the app logo in the middle, and an
// SOS button on the right that is always one tap away (CLAUDE.md: the SOS path is the top priority).
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo } from '@/components/brand';
import { ThemedText } from '@/components/themed-text';
import { AppInfo } from '@/config/app-info';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function AppHeader({ title }: { title: string }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bar,
        { paddingTop: insets.top + Spacing.two, backgroundColor: theme.background },
      ]}>
      {/* Logo sits in the exact middle, whatever the title and SOS widths are. */}
      <View
        style={[styles.center, { top: insets.top + Spacing.two }]}
        pointerEvents="none"
        accessible
        accessibilityRole="image"
        accessibilityLabel={AppInfo.displayName}>
        <Logo size={34} />
      </View>
      <View style={[styles.titlePill, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <ThemedText type="defaultBold" style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </ThemedText>
      </View>
      <Pressable
        onPress={() => router.push('/sos')}
        accessibilityRole="button"
        accessibilityLabel="Emergency"
        accessibilityHint="SOS to your night, 911, and campus police"
        hitSlop={12}
        style={({ pressed }) => [styles.sos, { backgroundColor: theme.danger, opacity: pressed ? 0.75 : 1 }]}>
        <ThemedText type="smallBold" themeColor="onDanger" allowFontScaling={false}>
          SOS
        </ThemedText>
      </Pressable>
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
  center: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Leaves room so a long title never runs under the centered logo.
  titlePill: {
    flexShrink: 1,
    maxWidth: '38%',
    minHeight: TapTarget - 16,
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  sos: {
    minHeight: TapTarget - 16,
    minWidth: TapTarget,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
