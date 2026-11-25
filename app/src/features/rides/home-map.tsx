// Map for picking your Home: drag the map so the pin in the middle sits on your building.
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView from 'react-native-maps';

import { Icon } from '@/components/icon';
import { useColorScheme } from '@/hooks/use-color-scheme';

import type { Point } from './links';

type Props = {
  value: Point;
  onChange: (center: Point) => void;
  /** Change this to move the map to `value` (e.g. after "Use my location"). */
  recenterKey: number;
};

const DELTA = 0.004;

export function HomeMap({ value, onChange, recenterKey }: Props) {
  const scheme = useColorScheme();
  const ref = useRef<MapView>(null);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    if (recenterKey === 0) return;
    ref.current?.animateToRegion({ ...valueRef.current, latitudeDelta: DELTA, longitudeDelta: DELTA }, 300);
  }, [recenterKey]);

  return (
    <View style={styles.wrap} accessible accessibilityLabel="Map. Drag it so the pin is on your building.">
      <MapView
        ref={ref}
        style={StyleSheet.absoluteFill}
        initialRegion={{ ...value, latitudeDelta: DELTA, longitudeDelta: DELTA }}
        onRegionChangeComplete={(r) => onChange({ latitude: r.latitude, longitude: r.longitude })}
        showsUserLocation
        userInterfaceStyle={scheme === 'dark' ? 'dark' : 'light'}
        rotateEnabled={false}
        pitchEnabled={false}
      />
      {/* The pin stays in the middle; the map moves under it. */}
      <View pointerEvents="none" style={styles.pin}>
        <Icon name="house.circle.fill" size={44} color="primaryText" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  pin: { position: 'absolute', top: '50%', left: '50%', marginLeft: -22, marginTop: -44 },
});
