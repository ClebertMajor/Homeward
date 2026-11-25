import type { SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

type Props = Omit<TextInputProps, 'style'> & {
  label: string;
  /** Helper text shown under the field. */
  hint?: string;
  error?: string | null;
  large?: boolean;
  /** Small icon inside the field, before the text (e.g., "envelope", "lock"). */
  icon?: SymbolViewProps['name'];
};

export function TextField({ label, hint, error, large, icon, ...input }: Props) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? theme.danger : focused ? theme.primary : theme.border;

  return (
    <View style={styles.wrap}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <View style={[styles.box, { backgroundColor: theme.surfaceRaised, borderColor }]}>
        {icon ? <Icon name={icon} size={18} color="textSecondary" /> : null}
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={hint}
          placeholderTextColor={theme.textSecondary}
          selectionColor={theme.primary}
          keyboardAppearance={scheme === 'dark' ? 'dark' : 'light'}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={[styles.input, large && styles.large, { color: theme.text }]}
        />
      </View>
      {error ? (
        <ThemedText type="small" themeColor="dangerText" accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      ) : hint ? (
        <ThemedText type="small" themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  box: {
    minHeight: TapTarget,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  input: { flex: 1, minHeight: TapTarget - 4, paddingVertical: Spacing.three, fontSize: 17 },
  large: { fontSize: 28, letterSpacing: 4, textAlign: 'center', fontWeight: '600' },
});
