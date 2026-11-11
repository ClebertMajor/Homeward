import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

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
};

/** Standard screen: themed background, safe areas, keyboard avoidance, scrolling. */
export function Screen({ children, footer, centered, hasHeader }: Props) {
  const theme = useTheme();
  const edges: Edge[] = hasHeader ? ['bottom', 'left', 'right'] : ['top', 'bottom', 'left', 'right'];

  return (
    <SafeAreaView edges={edges} style={[styles.flex, { backgroundColor: theme.background }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.content, centered && styles.centered]}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled">
          <View style={styles.inner}>{children}</View>
        </ScrollView>
        {footer ? <View style={[styles.footer, styles.inner]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: Spacing.four, paddingVertical: Spacing.four },
  centered: { justifyContent: 'center' },
  inner: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', gap: Spacing.four },
  footer: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.three, gap: Spacing.three },
});
