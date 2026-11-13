// Map of everyone sharing in a session (Apple Maps on iOS via react-native-maps).
import { StyleSheet, useColorScheme, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { formatAge, isStale, regionFor } from './sharing';

export type MapPerson = {
  userId: string;
  name: string;
  latitude: number;
  longitude: number;
  recordedAt: string;
  isMe: boolean;
};

export function SharedMap({ people }: { people: MapPerson[] }) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const region = regionFor(people);
  if (!region) return null;

  const summary = people
    .map((p) => `${p.isMe ? 'You' : p.name}, updated ${formatAge(p.recordedAt)}`)
    .join('. ');

  return (
    <View
      style={[styles.frame, { borderColor: theme.border }]}
      accessible
      accessibilityLabel={`Map of people sharing. ${summary}.`}>
      <MapView
        style={styles.map}
        initialRegion={region}
        userInterfaceStyle={scheme === 'dark' ? 'dark' : 'light'}
        showsPointsOfInterests={false}
        pitchEnabled={false}
        rotateEnabled={false}
        toolbarEnabled={false}>
        {people.map((p) => (
          <Marker
            key={p.userId}
            coordinate={{ latitude: p.latitude, longitude: p.longitude }}
            title={p.isMe ? `${p.name} (you)` : p.name}
            description={`Updated ${formatAge(p.recordedAt)}`}
            pinColor={isStale(p.recordedAt) ? theme.textSecondary : p.isMe ? theme.primary : theme.success}
            opacity={isStale(p.recordedAt) ? 0.6 : 1}
          />
        ))}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { height: 280, borderRadius: Radius.lg, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  map: { flex: 1 },
});
