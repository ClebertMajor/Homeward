// Set your Home for "Get home": a name you choose (dorm-friendly) and a pin on the map.
// Only you can see it.
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { confirm } from '@/components/choose';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Radius } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { HomeMap } from '@/features/rides/home-map';
import type { Point } from '@/features/rides/links';
import { freshFix } from '@/features/sos/payload';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError } from '@/services';

/** Asks for "While Using" location, explaining first. */
async function allowLocation(): Promise<boolean> {
  const current = await Location.getForegroundPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) {
    Alert.alert('Location is off for this app', 'Turn it on in Settings, or drag the map to your building instead.', [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => void Linking.openSettings() },
    ]);
    return false;
  }
  const go = await new Promise<boolean>((resolve) =>
    Alert.alert(
      'Use where you are now?',
      'This only puts the pin where you’re standing. Your Home stays private to you. Your phone will ask for permission next.',
      [
        { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', onPress: () => resolve(true) },
      ],
    ),
  );
  return go && (await Location.requestForegroundPermissionsAsync()).granted;
}

export default function HomePlaceScreen() {
  const theme = useTheme();
  const { profile } = useAuth();
  // null = not touched yet: show the saved Home (or the middle of campus).
  const [nameEdit, setName] = useState<string | null>(null);
  const [pointEdit, setPoint] = useState<Point | null>(null);
  const [recenter, setRecenter] = useState(0);
  const [busy, setBusy] = useState<'save' | 'locate' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [home, campuses] = await Promise.all([api.home.get(), api.profiles.listCampuses()]);
    const campus = campuses.find((c) => c.id === profile?.campus_id) ?? campuses[0] ?? null;
    return { home, campus };
  }, [profile?.campus_id]);
  const { data, error: loadError } = useFocusLoad(load);

  const name = nameEdit ?? data?.home?.name ?? '';
  const point: Point | null =
    pointEdit ??
    (data?.home
      ? { latitude: data.home.latitude, longitude: data.home.longitude }
      : data?.campus
        ? { latitude: data.campus.center_lat, longitude: data.campus.center_lng }
        : null);

  async function locateMe() {
    setBusy('locate');
    try {
      if (!(await allowLocation())) return;
      const fix = await freshFix(10_000);
      if (!fix) {
        Alert.alert('Couldn’t find you', 'Drag the map so the pin is on your building instead.');
        return;
      }
      setPoint({ latitude: fix.latitude, longitude: fix.longitude });
      setRecenter((n) => n + 1);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!point) return;
    if (!name.trim()) {
      setError('Give it a name, like “Pentagon, Building 3”.');
      return;
    }
    setBusy('save');
    setError(null);
    try {
      await api.home.set(name.trim(), point.latitude, point.longitude);
      router.back();
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(null);
    }
  }

  if (!point) {
    return (
      <Screen hasHeader>
        {loadError ? (
          <ThemedText themeColor="dangerText">{loadError}</ThemedText>
        ) : (
          <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" />
        )}
      </Screen>
    );
  }

  return (
    <Screen hasHeader footer={<Button label="Save my Home" onPress={() => void save()} busy={busy === 'save'} />}>
      <TextField
        label="Name it"
        value={name}
        onChangeText={(t) => {
          setName(t);
          setError(null);
        }}
        placeholder="Pentagon, Building 3"
        maxLength={60}
        error={error}
        hint="Shows up as the destination in Uber and Lyft."
      />
      <ThemedText themeColor="textSecondary">Drag the map so the pin is on your building.</ThemedText>
      <View style={[styles.map, { borderColor: theme.border }]}>
        <HomeMap value={point} onChange={setPoint} recenterKey={recenter} />
      </View>
      <Button label="Use where I am now" icon="location.fill" variant="secondary" busy={busy === 'locate'} onPress={() => void locateMe()} />
      {data?.home ? (
        <Button
          label="Remove my Home"
          variant="dangerQuiet"
          onPress={() =>
            confirm('Remove your Home?', 'Ride links will open without a destination.', 'Remove', () =>
              void api.home.clear().then(
                () => router.back(),
                (e: unknown) => Alert.alert('That didn’t work', toApiError(e).message),
              ),
            )
          }
        />
      ) : null}
      <ThemedText type="small" themeColor="textSecondary">
        Only you can see your Home. It’s only used to fill in ride links.
      </ThemedText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  map: { height: 320, borderRadius: Radius.lg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
});
