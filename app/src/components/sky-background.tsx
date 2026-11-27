// Decorative sky behind the tab screens: a sun by day and a moon by night, sitting in the
// top-right and following a slow arc with the time. When the app flips between day and night
// (7 AM / 7 PM) one sinks and fades while the other rises.
//
// Kept light on purpose (CLAUDE.md: low battery, used in the dark):
// - Nothing loops. Position updates every few minutes; the only animation is the day/night swap.
// - Reduce Motion: no movement, it just appears.
// - It sits behind opaque cards in the top-right, so text stays readable.
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { skyProgress, useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

const BODY = 50;
/** Arc: highest at the middle of the day/night, lowest near rise and set. */
const ARC_TOP = 10;
const ARC_LOW = 96;
/** Soft glow: rings of growing size and fading strength (no blur needed). */
const GLOW = [
  { scale: 1.5, opacity: 0.22 },
  { scale: 2.2, opacity: 0.12 },
  { scale: 3.1, opacity: 0.06 },
] as const;
/** How far the outgoing body sinks during the swap. */
const SINK = 260;

const STARS = [
  { x: 0.18, y: 40, s: 3 },
  { x: 0.34, y: 110, s: 2 },
  { x: 0.52, y: 26, s: 2 },
  { x: 0.66, y: 168, s: 3 },
  { x: 0.9, y: 210, s: 2 },
  { x: 0.08, y: 190, s: 2 },
  { x: 0.44, y: 230, s: 2 },
] as const;

const CRATERS = [
  { x: 0.22, y: 0.24, s: 0.22 },
  { x: 0.56, y: 0.5, s: 0.16 },
  { x: 0.3, y: 0.62, s: 0.12 },
] as const;

function Glow({ color }: { color: string }) {
  return (
    <>
      {GLOW.map((g) => (
        <View
          key={g.scale}
          style={[
            styles.glow,
            { width: BODY * g.scale, height: BODY * g.scale, opacity: g.opacity, backgroundColor: color },
          ]}
        />
      ))}
    </>
  );
}

/** Re-reads the clock every 5 minutes so the arc position stays current. */
function useProgress(): number {
  const [progress, setProgress] = useState(() => skyProgress(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setProgress(skyProgress(new Date())), 5 * 60_000);
    return () => clearInterval(timer);
  }, []);
  return progress;
}

/** `offsetTop`: where the sky's arc starts (below a see-through header), so the sun and moon
 * sit clear of the title while their glow can spread up behind it. */
export function SkyBackground({ offsetTop = 0 }: { offsetTop?: number }) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const reduceMotion = useReducedMotion();
  const { width } = useWindowDimensions();
  const progress = useProgress();

  // 0 = day (sun up), 1 = night (moon up).
  const night = scheme === 'dark' ? 1 : 0;
  const phase = useSharedValue(night);
  // A gentle rise the first time the screen appears.
  const rise = useSharedValue(reduceMotion ? 0 : 1);

  useEffect(() => {
    const easing = Easing.inOut(Easing.cubic);
    phase.value = reduceMotion ? night : withTiming(night, { duration: 1800, easing });
  }, [night, reduceMotion, phase]);

  useEffect(() => {
    rise.value = reduceMotion ? 0 : withTiming(0, { duration: 1200, easing: Easing.out(Easing.cubic) });
  }, [reduceMotion, rise]);

  // Arc across the right half of the screen, so it stays clear of titles on the left.
  const left = width * 0.5 + (width * 0.5 - BODY - 24) * progress;
  const top = offsetTop + ARC_LOW - (ARC_LOW - ARC_TOP) * Math.sin(Math.PI * progress);

  const sunStyle = useAnimatedStyle(() => ({
    opacity: interpolate(phase.value, [0, 0.6], [1, 0], 'clamp'),
    transform: [{ translateY: phase.value * SINK + rise.value * 40 }],
  }));
  const moonStyle = useAnimatedStyle(() => ({
    opacity: interpolate(phase.value, [0.4, 1], [0, 1], 'clamp'),
    transform: [{ translateY: (1 - phase.value) * SINK + rise.value * 40 }],
  }));
  const starsStyle = useAnimatedStyle(() => ({ opacity: interpolate(phase.value, [0.5, 1], [0, 0.7], 'clamp') }));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, starsStyle]}>
        {STARS.map((star, i) => (
          <View
            key={i}
            style={{
              position: 'absolute',
              left: width * star.x,
              top: offsetTop + star.y,
              width: star.s,
              height: star.s,
              borderRadius: star.s,
              backgroundColor: theme.onHeroMuted,
            }}
          />
        ))}
      </Animated.View>

      <Animated.View style={[styles.body, { left, top }, sunStyle]}>
        <Glow color={theme.warning} />
        <View style={[styles.disc, { backgroundColor: theme.warning }]} />
      </Animated.View>

      <Animated.View style={[styles.body, { left, top }, moonStyle]}>
        <Glow color={theme.onHeroMuted} />
        <View style={[styles.disc, { backgroundColor: theme.onHeroMuted }]} />
        {CRATERS.map((c, i) => (
          <View
            key={i}
            style={{
              position: 'absolute',
              left: c.x * BODY,
              top: c.y * BODY,
              width: c.s * BODY,
              height: c.s * BODY,
              borderRadius: BODY,
              backgroundColor: theme.textSecondary,
              opacity: 0.22,
            }}
          />
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { position: 'absolute', width: BODY, height: BODY, alignItems: 'center', justifyContent: 'center' },
  disc: { position: 'absolute', width: BODY, height: BODY, borderRadius: BODY / 2 },
  glow: { position: 'absolute', borderRadius: 999 },
});
