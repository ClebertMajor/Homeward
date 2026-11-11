import type { SymbolViewProps } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Variant = 'primary' | 'secondary' | 'danger' | 'dangerQuiet';

type Props = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: SymbolViewProps['name'];
  disabled?: boolean;
  busy?: boolean;
  accessibilityHint?: string;
};

const FILL: Record<Variant, ThemeColor> = {
  primary: 'primary',
  secondary: 'surfaceRaised',
  danger: 'danger',
  dangerQuiet: 'surfaceRaised',
};
const INK: Record<Variant, ThemeColor> = {
  primary: 'onPrimary',
  secondary: 'text',
  danger: 'onDanger',
  dangerQuiet: 'dangerText',
};

export function Button({ label, onPress, variant = 'primary', icon, disabled, busy, accessibilityHint }: Props) {
  const theme = useTheme();
  const inactive = Boolean(disabled || busy);
  const ink = INK[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: Boolean(busy) }}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: theme[FILL[variant]], opacity: inactive ? 0.45 : pressed ? 0.75 : 1 },
      ]}>
      {busy ? (
        <ActivityIndicator color={theme[ink]} />
      ) : (
        <View style={styles.row}>
          {icon ? <Icon name={icon} size={20} color={ink} /> : null}
          <ThemedText type="defaultBold" themeColor={ink} style={styles.label}>
            {label}
          </ThemedText>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: TapTarget,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  label: { textAlign: 'center', flexShrink: 1 },
});
