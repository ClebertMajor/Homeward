import type { SymbolViewProps } from 'expo-symbols';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * primary: solid brand green. secondary: white with an outline. inverse: white on a green
 * hero card. danger: solid red (SOS, destructive). dangerQuiet: outlined, red text.
 */
type Variant = 'primary' | 'secondary' | 'inverse' | 'danger' | 'dangerQuiet';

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
  secondary: 'surface',
  inverse: 'surface',
  danger: 'danger',
  dangerQuiet: 'surface',
};
const INK: Record<Variant, ThemeColor> = {
  primary: 'onPrimary',
  secondary: 'primaryText',
  inverse: 'primaryText',
  danger: 'onDanger',
  dangerQuiet: 'dangerText',
};
const OUTLINED: Record<Variant, boolean> = {
  primary: false,
  secondary: true,
  inverse: false,
  danger: false,
  dangerQuiet: true,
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
        {
          backgroundColor: theme[FILL[variant]],
          borderColor: OUTLINED[variant] ? theme.borderStrong : 'transparent',
          opacity: inactive ? 0.45 : pressed ? 0.75 : 1,
        },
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

/** Text-only action ("Back to home", "Forgot your password?"). */
export function LinkButton({
  label,
  onPress,
  color = 'primaryText',
  disabled,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  color?: ThemeColor;
  disabled?: boolean;
  accessibilityHint?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled) }}
      hitSlop={8}
      style={({ pressed }) => [styles.link, { opacity: disabled ? 0.45 : pressed ? 0.6 : 1 }]}>
      <ThemedText type="smallBold" themeColor={color} style={styles.label}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: TapTarget,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  label: { textAlign: 'center', flexShrink: 1 },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.three },
});
