// Full-screen map for a night out (Apple Maps via react-native-maps). Each person who's
// sharing gets a round pin with their photo (or initials in their color); stale points fade.
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { Icon } from '@/components/icon';
import { Avatar } from '@/components/list';
import { ThemedText } from '@/components/themed-text';
import { Spacing, TapTarget } from '@/constants/theme';
import type { AvatarColor } from '@/features/profile/format';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

import { formatAge, isStale, regionFor, type Region } from './sharing';

export type MapPerson = {
  userId: string;
  name: string;
  latitude: number;
  longitude: number;
  recordedAt: string;
  isMe: boolean;
  avatarColor?: AvatarColor | null;
  photoUrl?: string | null;
};

type Props = {
  people: MapPerson[];
  /** Where to look when nobody is sharing (the campus center). */
  fallback: { latitude: number; longitude: number };
  /** Space covered by the header and the sheet, so pins aren't hidden behind them. */
  padding: { top: number; bottom: number };
  /** Short note floating on the map, e.g. "Nobody's sharing yet". */
  notice?: string;
  /** Move the map to this person (a new `at` re-centers even on the same person). */
  focus?: { userId: string; at: number } | null;
};

const FALLBACK_DELTA = 0.03;
/** Avatar inside a map pin (the pin adds a status ring around it). */
const PIN_AVATAR = 34;

export function NightMap({ people, fallback, padding, notice, focus }: Props) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const ref = useRef<MapView>(null);
  const region: Region =
    regionFor(people) ?? { ...fallback, latitudeDelta: FALLBACK_DELTA, longitudeDelta: FALLBACK_DELTA };

  // Fit everyone the first time points show up (later moves don't yank the map around).
  const fittedOnce = useRef(people.length > 0);
  useEffect(() => {
    if (fittedOnce.current || people.length === 0) return;
    fittedOnce.current = true;
    const r = regionFor(people);
    if (r) ref.current?.animateToRegion(r, 400);
  }, [people]);

  // Latest people, read by the focus effect so it runs only on a new focus request,
  // not on every location refresh.
  const peopleRef = useRef(people);
  useEffect(() => {
    peopleRef.current = people;
  }, [people]);

  useEffect(() => {
    if (!focus) return;
    const p = peopleRef.current.find((x) => x.userId === focus.userId);
    if (p) {
      ref.current?.animateToRegion(
        { latitude: p.latitude, longitude: p.longitude, latitudeDelta: 0.005, longitudeDelta: 0.005 },
        400,
      );
    }
  }, [focus]);

  function fitEveryone() {
    const r = regionFor(people);
    if (r) ref.current?.animateToRegion(r, 400);
  }

  const summary =
    people.length === 0
      ? notice ?? 'Map. Nobody is sharing their location.'
      : `Map. ${people.map((p) => `${p.isMe ? 'You' : p.name}, updated ${formatAge(p.recordedAt)}`).join('. ')}.`;

  return (
    <View style={StyleSheet.absoluteFill}>
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        initialRegion={region}
        mapPadding={{ top: padding.top, bottom: padding.bottom, left: 0, right: 0 }}
        userInterfaceStyle={scheme === 'dark' ? 'dark' : 'light'}
        showsPointsOfInterests={false}
        pitchEnabled={false}
        rotateEnabled={false}
        toolbarEnabled={false}
        accessibilityLabel={summary}>
        {people.map((p) => {
          const stale = isStale(p.recordedAt);
          const ring = stale ? theme.textSecondary : p.isMe ? theme.primary : theme.success;
          return (
            <Marker
              key={p.userId}
              coordinate={{ latitude: p.latitude, longitude: p.longitude }}
              title={p.isMe ? `${p.name} (you)` : p.name}
              description={`Updated ${formatAge(p.recordedAt)}`}
              anchor={{ x: 0.5, y: 0.5 }}
              opacity={stale ? 0.6 : 1}>
              <View style={[styles.pin, { borderColor: ring, backgroundColor: theme.surfaceRaised }]}>
                <Avatar name={p.name} size={PIN_AVATAR} color={p.avatarColor} photoUrl={p.photoUrl} />
              </View>
            </Marker>
          );
        })}
      </MapView>

      {notice ? (
        <View pointerEvents="none" style={[styles.notice, { top: padding.top + Spacing.two, backgroundColor: theme.surface }]}>
          <ThemedText type="small" themeColor="textSecondary">
            {notice}
          </ThemedText>
        </View>
      ) : null}

      {people.length > 0 ? (
        <Pressable
          onPress={fitEveryone}
          accessibilityRole="button"
          accessibilityLabel="Show everyone on the map"
          style={({ pressed }) => [
            styles.fit,
            { top: padding.top + Spacing.two, backgroundColor: theme.surface, opacity: pressed ? 0.75 : 1 },
          ]}>
          <Icon name="person.2.fill" color="primaryText" />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pin: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 999,
  },
  fit: {
    position: 'absolute',
    right: Spacing.three,
    width: TapTarget,
    height: TapTarget,
    borderRadius: TapTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
