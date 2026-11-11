// Basic labeled text input. Visual design gets a full pass in M1 step 3.
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

type Props = Omit<TextInputProps, 'style'> & { label: string; error?: string | null };

export function TextField({ label, error, ...input }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={theme.textSecondary}
        style={[
          styles.input,
          { color: theme.text, backgroundColor: theme.backgroundElement, borderColor: error ? '#DC2626' : 'transparent' },
        ]}
        {...input}
      />
      {error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontSize: 16, fontWeight: '600' },
  input: { minHeight: 56, borderRadius: 14, borderWidth: 2, paddingHorizontal: 16, fontSize: 18 },
  error: { color: '#DC2626', fontSize: 15 },
});
