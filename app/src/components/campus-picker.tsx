import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Campus } from '@/services';

type Props = { campuses: Campus[]; value: string | null; onChange: (id: string) => void };

export function CampusPicker({ campuses, value, onChange }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel="Campus">
      <ThemedText type="smallBold">Campus</ThemedText>
      {campuses.map((c) => {
        const selected = c.id === value;
        return (
          <Pressable
            key={c.id}
            onPress={() => onChange(c.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={c.name}
            style={({ pressed }) => [
              styles.option,
              {
                backgroundColor: pressed ? theme.surfaceRaised : theme.surface,
                borderColor: selected ? theme.primary : theme.border,
              },
            ]}>
            <ThemedText type="defaultBold" style={styles.name}>
              {c.name}
            </ThemedText>
            <Icon
              name={selected ? 'checkmark.circle.fill' : 'circle'}
              color={selected ? 'primaryText' : 'textSecondary'}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  option: {
    minHeight: TapTarget,
    borderRadius: Radius.md,
    borderWidth: 2,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  name: { flex: 1 },
});
