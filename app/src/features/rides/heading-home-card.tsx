// On the night screen while you're heading home: your ETA, "I'm home", directions again,
// change the time, or "Not going home yet".
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { pick } from '@/components/choose';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { formatTime } from '@/features/plans/format';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type HeadingHome } from '@/services';

import { travelLabel } from './heading-home';
import { openDirections } from './heading-home-flow';

type Props = {
  sessionId: string;
  state: HeadingHome;
  /** Your SOS is still on: "I'm home" waits until it's resolved. */
  sosOpen: boolean;
  /** In a designated driver's car: their name, shown instead of "Getting a ride". */
  ridingWith?: string | null;
  onArrived: () => void;
  onChanged: () => void;
};

export function HeadingHomeCard({ sessionId, state, sosOpen, ridingWith, onArrived, onChanged }: Props) {
  const theme = useTheme();
  const how = ridingWith ? `Riding with ${ridingWith}` : travelLabel(state.travel);
  const [busy, setBusy] = useState<'home' | 'time' | 'cancel' | 'directions' | null>(null);
  const late = state.stage >= 1;

  async function run(key: NonNullable<typeof busy>, action: () => Promise<unknown>, after?: () => void) {
    setBusy(key);
    try {
      await action();
      after?.();
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      setBusy(null);
      onChanged();
    }
  }

  async function changeTime() {
    const minutes = [10, 15, 30, 45, 60];
    const i = await pick('About when will you be home?', minutes.map((m) => (m === 60 ? 'About 1 hour from now' : `About ${m} min from now`)));
    const m = i === null ? undefined : minutes[i];
    if (m === undefined) return;
    void run('time', () => api.sessions.startHeadingHome(sessionId, state.travel, new Date(Date.now() + m * 60_000)));
  }

  function arrived() {
    if (sosOpen) {
      Alert.alert('Your SOS is still on', 'Mark yourself safe (or a false alarm) first, so your night knows.');
      return;
    }
    void run('home', () => api.sessions.arrivedHome(sessionId), onArrived);
  }

  return (
    <View
      style={[styles.card, { backgroundColor: theme.surface, borderColor: state.stage >= 2 ? theme.danger : late ? theme.primary : 'transparent' }]}>
      <View
        style={styles.header}
        accessible
        accessibilityLabel={`You’re heading home. ${how}, home by about ${formatTime(state.eta)}.`}>
        <Icon name="house.fill" size={28} color={state.stage >= 2 ? 'dangerText' : 'primaryText'} />
        <View style={styles.flex}>
          <ThemedText type="heading">{late ? 'Home yet?' : 'You’re heading home'}</ThemedText>
          <ThemedText themeColor="textSecondary">
            {how} · home by about {formatTime(state.eta)}
          </ThemedText>
          {state.stage >= 2 ? (
            <ThemedText themeColor="dangerText">Your group was told you’re not home yet.</ThemedText>
          ) : late ? (
            <ThemedText themeColor="textSecondary">Your group will be told soon.</ThemedText>
          ) : (
            <ThemedText themeColor="textSecondary">Your group can see this.</ThemedText>
          )}
        </View>
      </View>
      <Button label="I’m home" icon="checkmark" busy={busy === 'home'} onPress={arrived} accessibilityHint="Tells your night and leaves it" />
      {state.travel !== 'ride' ? (
        <Button
          label={state.travel === 'walk' ? 'Walking directions' : `Open ${travelLabel(state.travel)}`}
          icon={state.travel === 'walk' ? 'figure.walk' : 'car.fill'}
          variant="secondary"
          busy={busy === 'directions'}
          onPress={() =>
            void run('directions', async () => openDirections(state.travel, await api.home.get().catch(() => null)))
          }
        />
      ) : null}
      <View style={styles.row}>
        <View style={styles.flex}>
          <Button label="Change time" variant="secondary" busy={busy === 'time'} onPress={() => void changeTime()} />
        </View>
        <View style={styles.flex}>
          <Button
            label="Not yet"
            variant="secondary"
            busy={busy === 'cancel'}
            onPress={() => void run('cancel', () => api.sessions.cancelHeadingHome(sessionId))}
            accessibilityHint="You're not heading home after all; check-ins restart"
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg, borderWidth: 2 },
  header: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  flex: { flex: 1, gap: Spacing.one },
  row: { flexDirection: 'row', gap: Spacing.two },
});
