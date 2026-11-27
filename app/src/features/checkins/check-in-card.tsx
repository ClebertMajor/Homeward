// "Check-ins" card on the night screen: countdown, "I'm OK" and snooze (once due), reminders, opt-out,
// and (for hosts/co-hosts) the interval.
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Row } from '@/components/list';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type CheckInState } from '@/services';

import { canSnooze, intervalLabel, isDueSoon, myCountdown, SNOOZE_MINUTES } from './format';
import { IntervalPicker } from './interval-picker';
import { registerForPush } from './push';
import { askForReminders, remindersAllowed, syncReminder } from './reminders';

type Props = {
  sessionId: string;
  title: string;
  state: CheckInState;
  canSetInterval: boolean;
  intervalMinutes: number;
  onChanged: () => void;
};

/** Re-renders every 30 seconds so the countdown stays current. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function CheckInCard({ sessionId, title, state, canSetInterval, intervalMinutes, onChanged }: Props) {
  const theme = useTheme();
  const now = useNow();
  const [busy, setBusy] = useState<'ok' | 'snooze' | 'toggle' | 'interval' | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [pickingInterval, setPickingInterval] = useState(false);

  useEffect(() => {
    let live = true;
    void remindersAllowed().then((a) => {
      if (live) setAllowed(a);
    });
    return () => {
      live = false;
    };
  }, []);

  async function run(key: NonNullable<typeof busy>, action: () => Promise<Date | void>) {
    setBusy(key);
    try {
      const next = await action();
      if (next instanceof Date) await syncReminder({ sessionId, title, dueAt: next.toISOString() });
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      setBusy(null);
      onChanged();
    }
  }

  const missed = state.stage >= 3;
  const urgent = missed || isDueSoon(state, now);
  const heading = !state.enabled ? 'Check-ins are off' : missed ? 'You missed a check-in' : urgent ? 'Time to check in' : 'Check-ins';

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surface, borderColor: missed ? theme.danger : urgent ? theme.primary : 'transparent' },
      ]}>
      <View style={styles.header} accessible accessibilityLabel={`${heading}. ${myCountdown(state, now)}`}>
        <Icon
          name={missed ? 'exclamationmark.circle.fill' : state.enabled ? 'checkmark.shield.fill' : 'checkmark.shield'}
          size={28}
          color={missed ? 'dangerText' : state.enabled ? 'primaryText' : 'textSecondary'}
        />
        <View style={styles.text}>
          <ThemedText type="heading" themeColor={missed ? 'dangerText' : 'text'}>
            {heading}
          </ThemedText>
          <ThemedText themeColor="textSecondary">{myCountdown(state, now)}</ThemedText>
        </View>
      </View>

      {/* "I'm OK" and snooze appear only once a check-in is due (5 minutes before, or late). */}
      {state.enabled && state.dueAt && urgent ? (
        <Button
          label="I’m OK"
          icon="checkmark"
          busy={busy === 'ok'}
          onPress={() => void run('ok', () => api.checkIns.checkIn(sessionId))}
          accessibilityHint="Checks you in and resets your timer"
        />
      ) : null}
      {canSnooze(state) && urgent ? (
        <Button
          label={`Snooze ${SNOOZE_MINUTES} min (once tonight)`}
          icon="zzz"
          variant="secondary"
          busy={busy === 'snooze'}
          onPress={() => void run('snooze', () => api.checkIns.snooze(sessionId))}
        />
      ) : null}
      {state.enabled && allowed === false ? (
        <Button
          label="Get reminders on my phone"
          icon="bell.badge"
          variant="secondary"
          onPress={() =>
            void askForReminders().then((ok) => {
              setAllowed(ok);
              if (ok) {
                void syncReminder({ sessionId, title, dueAt: state.dueAt });
                void registerForPush(api);
              }
            })
          }
        />
      ) : null}

      <View style={[styles.rows, { borderTopColor: theme.border }]}>
        {canSetInterval ? (
          <Row
            title="How often"
            detail={intervalLabel(intervalMinutes)}
            icon="clock.arrow.circlepath"
            onPress={() => setPickingInterval(true)}
            accessibilityHint="Opens a wheel to pick 15 minutes to 2 hours"
          />
        ) : (
          <Row title="How often" detail={intervalLabel(intervalMinutes)} icon="clock.arrow.circlepath" />
        )}
        <Row
          title={state.enabled ? 'Turn off check-ins for me' : 'Turn on check-ins for me'}
          icon={state.enabled ? 'bell.slash' : 'bell'}
          onPress={() =>
            void run('toggle', async () => {
              await api.checkIns.setEnabled(sessionId, !state.enabled);
              if (state.enabled) await syncReminder({ sessionId, title, dueAt: null });
            })
          }
          accessibilityHint={state.enabled ? 'Your night will see that check-ins are off for you' : undefined}
        />
      </View>

      {canSetInterval && pickingInterval ? (
        <IntervalPicker
          value={intervalMinutes}
          onCancel={() => setPickingInterval(false)}
          onDone={(m) => {
            setPickingInterval(false);
            if (m === intervalMinutes) return;
            void run('interval', async () => {
              const next = await api.checkIns.setInterval(sessionId, m);
              // Your timer restarted (unless you're late or have no timer): move your phone reminder.
              if (next) return next;
            });
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg, borderWidth: 2 },
  header: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  text: { flex: 1, gap: Spacing.one },
  rows: { borderTopWidth: StyleSheet.hairlineWidth, marginHorizontal: -Spacing.three },
});
