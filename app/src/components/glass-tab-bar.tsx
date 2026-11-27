// Floating "liquid glass" tab bar: a rounded pill that hovers above the bottom edge, with a
// highlight bubble that slides to the selected tab. A red SOS button sits in the middle slot:
// it isn't a tab, it opens the SOS screen (CLAUDE.md: SOS is always one tap away).
// - iOS 26+: real Liquid Glass (expo-glass-effect).
// - Older iOS and the web preview: a frosted translucent pill with a soft edge and shadow.
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { router, type Tabs } from 'expo-router';
import { useEffect, useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

/** Props Expo Router passes to a custom tab bar. */
type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

export const TAB_BAR_HEIGHT = 68;
/** Gap between the bar and the bottom of the screen (above the home indicator). */
const BOTTOM_GAP = 8;
const SIDE = 20;
const PAD = 6;
const SOS_SIZE = 52;

/** Space a screen should leave at the bottom so its content can scroll clear of the bar. */
export const TAB_BAR_SPACE = TAB_BAR_HEIGHT + BOTTOM_GAP + Spacing.three;

const liquidGlass = isLiquidGlassAvailable();

export function GlassTabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  // One extra slot for SOS, after the first half of the tabs.
  const sosSlot = Math.ceil(state.routes.length / 2);
  const count = state.routes.length + 1;
  const itemWidth = width > 0 ? (width - PAD * 2) / count : 0;

  const x = useSharedValue(0);
  useEffect(() => {
    const target = (state.index >= sosSlot ? state.index + 1 : state.index) * itemWidth;
    x.value = reduceMotion ? target : withSpring(target, { damping: 18, stiffness: 180, mass: 0.8 });
  }, [state.index, sosSlot, itemWidth, reduceMotion, x]);
  const bubbleStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  const items = (
    <View style={styles.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {itemWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.bubble,
            { width: itemWidth, backgroundColor: theme.glassActive, borderColor: theme.glassBorder },
            bubbleStyle,
          ]}
        />
      ) : null}
      {state.routes.map((route, index) => {
        const descriptor = descriptors[route.key];
        if (!descriptor) return null;
        const { options } = descriptor;
        const focused = state.index === index;
        const label = options.title ?? route.name;
        const color = focused ? theme.primaryText : theme.textSecondary;

        function onPress() {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        }

        const tab = (
          <Pressable
            key={route.key}
            onPress={onPress}
            onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
            style={({ pressed }) => [styles.item, { opacity: pressed ? 0.6 : 1 }]}>
            <View>
              {options.tabBarIcon?.({ focused, color, size: 24 })}
              {options.tabBarBadge !== undefined ? (
                <View
                  style={[styles.badge, { backgroundColor: theme.danger, borderColor: theme.glassBorder }]}
                  importantForAccessibility="no-hide-descendants">
                  <ThemedText type="smallBold" themeColor="onDanger" allowFontScaling={false} style={styles.badgeText}>
                    {String(options.tabBarBadge)}
                  </ThemedText>
                </View>
              ) : null}
            </View>
            <ThemedText
              type="smallBold"
              allowFontScaling={false}
              numberOfLines={1}
              style={[styles.label, { color }]}>
              {label}
            </ThemedText>
          </Pressable>
        );
        // The SOS slot goes just before the first tab of the second half.
        if (index !== sosSlot) return tab;
        return [
          <Pressable
            key="sos"
            onPress={() => router.push('/sos')}
            accessibilityRole="button"
            accessibilityLabel="Emergency"
            accessibilityHint="SOS to your night, 911, and campus police"
            style={({ pressed }) => [styles.item, { opacity: pressed ? 0.75 : 1 }]}>
            <View style={[styles.sos, { backgroundColor: theme.danger, borderColor: theme.glassBorder }]}>
              <ThemedText type="smallBold" themeColor="onDanger" allowFontScaling={false} style={styles.sosLabel}>
                SOS
              </ThemedText>
            </View>
          </Pressable>,
          tab,
        ];
      })}
    </View>
  );

  // Outer shell carries the shadow; the inner layer clips to the pill shape.
  return (
    <View
      style={[
        styles.shell,
        { bottom: Math.max(insets.bottom, Spacing.three) + BOTTOM_GAP - Spacing.two, shadowColor: theme.text },
      ]}>
      {liquidGlass ? (
        <GlassView style={styles.fill} glassEffectStyle="regular" colorScheme={scheme} isInteractive>
          {items}
        </GlassView>
      ) : (
        <View style={[styles.fill, styles.frosted, { backgroundColor: theme.glass, borderColor: theme.glassBorder }]}>
          {/* Thin highlight along the top edge, like light catching glass. */}
          <View pointerEvents="none" style={[styles.sheen, { backgroundColor: theme.onHero }]} />
          {items}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    position: 'absolute',
    left: SIDE,
    right: SIDE,
    height: TAB_BAR_HEIGHT,
    borderRadius: TAB_BAR_HEIGHT / 2,
    shadowOpacity: 0.16,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  fill: { flex: 1, borderRadius: TAB_BAR_HEIGHT / 2, overflow: 'hidden' },
  frosted: { borderWidth: 1 },
  sheen: { position: 'absolute', top: 0, left: 24, right: 24, height: 1, opacity: 0.35 },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', padding: PAD },
  bubble: {
    position: 'absolute',
    top: PAD,
    bottom: PAD,
    left: PAD,
    borderRadius: (TAB_BAR_HEIGHT - PAD * 2) / 2,
    borderWidth: 1,
  },
  item: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 11, lineHeight: 14 },
  sos: {
    width: SOS_SIZE,
    height: SOS_SIZE,
    borderRadius: SOS_SIZE / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Count on a tab icon (Activity). Sits on the icon's top-right corner.
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 11, lineHeight: 14 },
  sosLabel: { fontSize: 15, lineHeight: 18, fontWeight: '800', letterSpacing: 0.5 },
});
