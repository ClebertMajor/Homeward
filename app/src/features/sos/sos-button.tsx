// The SOS button: hold 2 seconds (the ring fills), then a full-screen 5-second countdown
// with a big Cancel. Only after that does anything get sent.
import { useEffect, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { CANCEL_MS, HOLD_MS, SosTrigger, type TriggerPhase } from './trigger';

type Props = {
  /** Who it goes to, for the countdown ("everyone in Friday"). */
  nightTitle: string;
  onSend: () => void;
  /** large: the Emergency screen. compact: floating on the night's map. */
  size?: 'large' | 'compact';
};

export function SosButton({ nightTitle, onSend, size = 'large' }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<TriggerPhase>({ phase: 'idle' });
  const [now, setNow] = useState(() => Date.now());
  const [fill] = useState(() => new Animated.Value(0));
  const [trigger] = useState(() => new SosTrigger(onSend, (s) => setPhase(s)));
  // Keep the latest onSend for when the countdown finishes.
  useEffect(() => trigger.setOnSend(onSend), [trigger, onSend]);

  // Leaving the screen mid-countdown cancels it (nothing is sent).
  useEffect(() => () => trigger.dispose(), [trigger]);

  useEffect(() => {
    if (phase.phase === 'holding') {
      fill.setValue(0);
      Animated.timing(fill, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: false }).start();
    } else {
      fill.stopAnimation();
      fill.setValue(0);
    }
    if (phase.phase === 'counting') {
      Vibration.vibrate();
      const timer = setInterval(() => setNow(Date.now()), 200);
      return () => clearInterval(timer);
    }
    if (phase.phase === 'sent') trigger.reset();
    return undefined;
  }, [phase, fill, trigger]);

  const seconds =
    phase.phase === 'counting' ? Math.max(1, Math.ceil((phase.sendsAt - now) / 1000)) : Math.round(CANCEL_MS / 1000);
  const large = size === 'large';
  const diameter = large ? 200 : 76;

  return (
    <>
      <Pressable
        onPressIn={() => trigger.press()}
        onPressOut={() => trigger.release()}
        accessibilityRole="button"
        accessibilityLabel="SOS"
        accessibilityHint={`Hold for 2 seconds to send an SOS to everyone in ${nightTitle}. You'll have ${Math.round(
          CANCEL_MS / 1000,
        )} seconds to cancel.`}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'activate') trigger.armNow();
        }}
        style={[
          styles.button,
          {
            width: diameter,
            height: diameter,
            borderRadius: diameter / 2,
            backgroundColor: theme.danger,
            borderColor: theme.background,
            borderWidth: large ? 6 : 3,
          },
        ]}>
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: diameter / 2,
              backgroundColor: theme.onDanger,
              opacity: 0.28,
              transform: [{ scale: fill }],
            },
          ]}
        />
        <ThemedText
          type={large ? 'title' : 'defaultBold'}
          allowFontScaling={!large ? false : undefined}
          style={{ color: theme.onDanger }}>
          SOS
        </ThemedText>
        {large ? (
          <ThemedText type="smallBold" style={{ color: theme.onDanger }}>
            {phase.phase === 'holding' ? 'Keep holding…' : 'Hold 2 seconds'}
          </ThemedText>
        ) : null}
      </Pressable>

      <Modal visible={phase.phase === 'counting'} animationType="fade" onRequestClose={() => {
        trigger.cancel();
      }}>
        <View
          style={[
            styles.countdown,
            { backgroundColor: theme.danger, paddingTop: insets.top + Spacing.six, paddingBottom: insets.bottom + Spacing.five },
          ]}
          accessibilityViewIsModal>
          <View style={styles.countdownText} accessible accessibilityLiveRegion="assertive">
            <ThemedText type="heading" style={{ color: theme.onDanger }}>
              Sending SOS in
            </ThemedText>
            <ThemedText style={[styles.seconds, { color: theme.onDanger }]} allowFontScaling={false}>
              {seconds}
            </ThemedText>
            <ThemedText type="defaultBold" style={[styles.center, { color: theme.onDanger }]}>
              Everyone in {nightTitle} will get an alert with your location.
            </ThemedText>
          </View>
          <Pressable
            onPress={() => trigger.cancel()}
            accessibilityRole="button"
            accessibilityLabel="Cancel SOS"
            accessibilityHint="Nothing will be sent"
            style={({ pressed }) => [
              styles.cancel,
              { backgroundColor: theme.onDanger, opacity: pressed ? 0.8 : 1 },
            ]}>
            <ThemedText type="title" style={{ color: theme.danger }}>
              Cancel
            </ThemedText>
          </Pressable>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', gap: Spacing.one },
  countdown: { flex: 1, paddingHorizontal: Spacing.four, justifyContent: 'space-between' },
  countdownText: { alignItems: 'center', gap: Spacing.three },
  seconds: { fontSize: 140, lineHeight: 160, fontWeight: '800' },
  center: { textAlign: 'center' },
  cancel: { minHeight: TapTarget * 2, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
});
