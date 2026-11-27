// Bottom sheet with an iOS scroll wheel (like the Clock app) for the check-in interval.
// Hosts and co-hosts only. The web preview gets a plain dropdown from the same Picker.
import { Picker } from '@react-native-picker/picker';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { durationLabel, INTERVAL_CHOICES } from './format';

// Mount it only while open, so it starts from the night's current interval each time.
type Props = {
  value: number;
  onCancel: () => void;
  onDone: (minutes: number) => void;
};

export function IntervalPicker({ value, onCancel, onDone }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState(value);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable
        style={styles.backdrop}
        onPress={onCancel}
        accessibilityRole="button"
        accessibilityLabel="Cancel"
      />
      <View
        style={[
          styles.sheet,
          { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, Spacing.four) },
        ]}>
        <View style={styles.header}>
          <ThemedText type="heading" accessibilityRole="header">
            Check in every
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Everyone’s timer restarts now. Anyone who’s already late still gets reminded.
          </ThemedText>
        </View>
        <Picker
          selectedValue={picked}
          onValueChange={(m) => setPicked(Number(m))}
          itemStyle={[styles.item, { color: theme.text }]}
          accessibilityLabel="Check-in interval">
          {INTERVAL_CHOICES.map((m) => (
            <Picker.Item key={m} label={durationLabel(m)} value={m} />
          ))}
        </Picker>
        <View style={styles.actions}>
          <Button label="Done" icon="checkmark" onPress={() => onDone(picked)} />
          <Button label="Cancel" variant="secondary" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Same dim in light and dark: it only has to push the screen behind back.
  backdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.4)' },
  sheet: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingTop: Spacing.four,
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
  },
  header: { gap: Spacing.one },
  item: { fontSize: 22 },
  actions: { gap: Spacing.two },
});
