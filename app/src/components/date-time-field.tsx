import DateTimePicker from '@react-native-community/datetimepicker';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  label: string;
  value: Date;
  onChange: (d: Date) => void;
  minimumDate?: Date;
  maximumDate?: Date;
  hint?: string;
};

/** Labeled iOS compact date + time picker that follows the app theme. */
export function DateTimeField({ label, value, onChange, minimumDate, maximumDate, hint }: Props) {
  const theme = useTheme();
  const scheme = useColorScheme();
  return (
    <View style={styles.wrap}>
      <View style={[styles.row, { backgroundColor: theme.surfaceRaised, borderColor: theme.border }]}>
        <ThemedText type="defaultBold" style={styles.label}>
          {label}
        </ThemedText>
        <DateTimePicker
          value={value}
          mode="datetime"
          display="compact"
          minuteInterval={5}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          themeVariant={scheme === 'dark' ? 'dark' : 'light'}
          accentColor={theme.primary}
          accessibilityLabel={label}
          onValueChange={(_e, date) => onChange(date)}
        />
      </View>
      {hint ? (
        <ThemedText type="small" themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
  row: {
    minHeight: TapTarget,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  label: { flexGrow: 1 },
});
