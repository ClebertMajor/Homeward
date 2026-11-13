import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { DateTimeField } from '@/components/date-time-field';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { clampEnd, defaultPlanTimes, formatTime, nowForStart } from '@/features/plans/format';
import { api, toApiError } from '@/services';

const HOUR = 3_600_000;

export default function NewPlanScreen() {
  const [title, setTitle] = useState('Tonight');
  const [place, setPlace] = useState('');
  const [openedAt] = useState(() => Date.now());
  const [{ startsAt, expectedEndAt }, setTimes] = useState(() => defaultPlanTimes());
  const [busy, setBusy] = useState<'now' | 'later' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save(mode: 'now' | 'later') {
    if (!title.trim()) {
      setError('Give your night a name.');
      return;
    }
    setBusy(mode);
    setError(null);
    try {
      // "Start now" keeps the chosen length but begins immediately.
      const start = mode === 'now' ? nowForStart() : startsAt;
      const end =
        mode === 'now'
          ? clampEnd(start, new Date(Math.max(expectedEndAt.getTime(), start.getTime() + 3 * HOUR)))
          : expectedEndAt;
      const session = await api.sessions.create({
        title,
        placeName: place.trim() || null,
        startsAt: start,
        expectedEndAt: end,
      });
      if (mode === 'now') {
        try {
          await api.sessions.start(session.id);
        } catch (e) {
          // The night exists; open it anyway and say why it didn't start.
          Alert.alert('Saved, but not started', toApiError(e).message);
        }
      }
      router.dismiss();
      router.push({ pathname: '/sessions/[id]', params: { id: session.id } });
    } catch (e) {
      setError(toApiError(e).message);
      setBusy(null);
    }
  }

  return (
    <Screen
      hasHeader
      footer={
        <>
          <Button label="Start now" icon="moon.stars.fill" onPress={() => void save('now')} busy={busy === 'now'} disabled={busy !== null} />
          <Button label="Save for later" variant="secondary" onPress={() => void save('later')} busy={busy === 'later'} disabled={busy !== null} />
        </>
      }>
      <ThemedText themeColor="textSecondary">
        You’ll be the host. Next, invite people with your code or from your friends. Nothing goes live until
        someone taps Start.
      </ThemedText>

      <TextField label="Name" value={title} onChangeText={setTitle} maxLength={60} returnKeyType="next" />
      <TextField
        label="Where (optional)"
        value={place}
        onChangeText={setPlace}
        placeholder="Tigerland, a friend’s place…"
        maxLength={100}
      />

      <View style={styles.block}>
        <DateTimeField
          label="Starts"
          value={startsAt}
          minimumDate={new Date(openedAt - HOUR)}
          maximumDate={new Date(openedAt + 14 * 24 * HOUR)}
          onChange={(d) =>
            setTimes((t) => ({
              startsAt: d,
              // Keep the same length of night when the start moves.
              expectedEndAt: clampEnd(d, new Date(d.getTime() + (t.expectedEndAt.getTime() - t.startsAt.getTime()))),
            }))
          }
        />
        <DateTimeField
          label="Home by about"
          value={expectedEndAt}
          minimumDate={new Date(startsAt.getTime() + 30 * 60_000)}
          maximumDate={new Date(startsAt.getTime() + 18 * HOUR)}
          onChange={(d) => setTimes((t) => ({ ...t, expectedEndAt: clampEnd(t.startsAt, d) }))}
          hint={`If nobody ends the night, it ends on its own around ${formatTime(
            new Date(Math.min(expectedEndAt.getTime() + 4 * HOUR, startsAt.getTime() + 12 * HOUR)),
          )}.`}
        />
      </View>

      {error ? (
        <ThemedText themeColor="dangerText" accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.three },
});
