// Bottom sheet with an iOS scroll wheel for how many seats you're offering (1-7).
// Same look as the check-in interval picker. The web preview gets a plain dropdown.
import { Picker } from '@react-native-picker/picker';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { DRIVE_DISCLAIMER, MAX_SEATS, MIN_SEATS, seatCountLabel } from './format';

const SEAT_CHOICES = Array.from({ length: MAX_SEATS - MIN_SEATS + 1 }, (_, i) => MIN_SEATS + i);

// Mount it only while open, so it starts from your current seats each time.
type Props = {
  /** Your current seats if you're already driving. */
  value: number | null;
  onCancel: () => void;
  onDone: (seats: number) => void;
};

export function SeatPicker({ value, onCancel, onDone }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState(value ?? 4);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityRole="button" accessibilityLabel="Cancel" />
      <View
        style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, Spacing.four) }]}>
        <View style={styles.header}>
          <ThemedText type="heading" accessibilityRole="header">
            {value ? 'How many seats do you have?' : 'Offer to drive'}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {DRIVE_DISCLAIMER}
          </ThemedText>
        </View>
        <Picker
          selectedValue={picked}
          onValueChange={(n) => setPicked(Number(n))}
          itemStyle={[styles.item, { color: theme.text }]}
          accessibilityLabel="Seats for riders">
          {SEAT_CHOICES.map((n) => (
            <Picker.Item key={n} label={seatCountLabel(n)} value={n} />
          ))}
        </Picker>
        <View style={styles.actions}>
          <Button label={value ? 'Save' : 'Offer seats'} icon="checkmark" onPress={() => onDone(picked)} />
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
