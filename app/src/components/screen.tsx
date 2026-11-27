import { use, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { HeaderHeightContext } from 'expo-router/react-navigation';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { TAB_BAR_SPACE } from '@/components/glass-tab-bar';
import { SkyBackground } from '@/components/sky-background';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  children: ReactNode;
  /** Pinned to the bottom, above the home indicator (e.g., the main action). */
  footer?: ReactNode;
  /** Center content vertically (sign-in style screens). */
  centered?: boolean;
  /** Screens under a navigation header shouldn't pad the top again. */
  hasHeader?: boolean;
  /** Enables pull-to-refresh. */
  onRefresh?: () => Promise<unknown>;
  /** Sun-by-day / moon-by-night backdrop (main tab screens). */
  sky?: boolean;
  /** Screen sits under the floating tab bar: leave room at the bottom to scroll clear of it. */
  inTabs?: boolean;
};

/** Standard screen: themed background, safe areas, keyboard avoidance, scrolling. */
export function Screen({ children, footer, centered, hasHeader, onRefresh, sky, inTabs }: Props) {
  const theme = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const edges: Edge[] = hasHeader ? ['bottom', 'left', 'right'] : ['top', 'bottom', 'left', 'right'];
  // Sky screens sit under a see-through header (tabs layout: headerTransparent), so the sky
  // reaches the top of the phone. Content starts below the header and scrolls out of sight there.
  const headerHeight = use(HeaderHeightContext) ?? 0;

  return (
    <SafeAreaView edges={edges} style={[styles.flex, { backgroundColor: theme.background }]}>
      {sky ? <SkyBackground offsetTop={headerHeight} /> : null}
      <KeyboardAvoidingView behavior="padding" style={[styles.flex, sky && { marginTop: headerHeight }]}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.content, centered && styles.centered, inTabs && !footer && styles.tabSpace]}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                tintColor={theme.textSecondary}
                onRefresh={() => {
                  setRefreshing(true);
                  void onRefresh().finally(() => setRefreshing(false));
                }}
              />
            ) : undefined
          }>
          <View style={styles.inner}>{children}</View>
        </ScrollView>
        {footer ? <View style={[styles.footer, styles.inner, inTabs && styles.tabSpace]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: Spacing.four, paddingVertical: Spacing.four },
  centered: { justifyContent: 'center' },
  tabSpace: { paddingBottom: TAB_BAR_SPACE },
  inner: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', gap: Spacing.four },
  footer: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.three, gap: Spacing.three },
});
