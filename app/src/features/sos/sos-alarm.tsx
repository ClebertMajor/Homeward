// In-app SOS alarm. If an SOS alert arrives while the app is open, it takes over the screen
// and keeps vibrating until you tap through to the SOS (which also counts as seeing it, so
// the repeat alerts stop). With the app closed, the server's repeat pushes do this job.
import * as Notifications from 'expo-notifications';
import { router, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { sosAlarmFrom, type SosAlarmInfo } from './format';

/** Buzz, pause, repeat (iOS uses a fixed-length buzz; the gaps set the rhythm). */
const PATTERN = [0, 800, 600];

export function SosAlarm() {
  const theme = useTheme();
  const pathname = usePathname();
  const where = useRef(pathname);
  useEffect(() => {
    where.current = pathname;
  }, [pathname]);
  const [alarm, setAlarm] = useState<SosAlarmInfo | null>(null);

  useEffect(() => {
    let sub: { remove: () => void } | null = null;
    try {
      sub = Notifications.addNotificationReceivedListener((n) => {
        const info = sosAlarmFrom(n.request.content);
        // Already looking at that SOS: no need to take over the screen.
        if (info && where.current !== `/sos/${info.sosId}`) setAlarm(info);
      });
    } catch {
      // Not available in the web preview.
    }
    return () => sub?.remove();
  }, []);

  useEffect(() => {
    if (!alarm) return;
    Vibration.vibrate(PATTERN, true);
    return () => Vibration.cancel();
  }, [alarm]);

  function open() {
    if (!alarm) return;
    const id = alarm.sosId;
    setAlarm(null);
    router.push({ pathname: '/sos/[id]', params: { id } });
  }

  return (
    <Modal visible={alarm !== null} animationType="fade" presentationStyle="fullScreen" onRequestClose={open}>
      <SafeAreaView style={[styles.screen, { backgroundColor: theme.danger }]}>
        <View style={styles.middle} accessible accessibilityLiveRegion="assertive" accessibilityRole="alert">
          <Icon name="exclamationmark.triangle.fill" size={72} color="onDanger" />
          <ThemedText type="title" themeColor="onDanger" style={styles.center}>
            {alarm?.title ?? 'SOS'}
          </ThemedText>
          {alarm?.body ? (
            <ThemedText themeColor="onDanger" style={styles.center}>
              {alarm.body}
            </ThemedText>
          ) : null}
        </View>
        <Button
          label="See where they are"
          icon="location.fill"
          variant="dangerQuiet"
          onPress={open}
          accessibilityHint="Stops the alarm and opens the SOS"
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: Spacing.four, justifyContent: 'space-between' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three },
  center: { textAlign: 'center' },
});
