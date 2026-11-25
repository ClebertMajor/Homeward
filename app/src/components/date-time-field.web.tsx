// Web dev preview only (never shipped): the native date/time picker doesn't exist in browsers,
// so the preview uses the browser's own date-and-time input. iOS uses date-time-field.tsx.
import { createElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  label: string;
  value: Date;
  onChange: (d: Date) => void;
  minimumDate?: Date;
  maximumDate?: Date;
  hint?: string;
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Local time as "YYYY-MM-DDTHH:mm" (what <input type="datetime-local"> uses). */
function toInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromInput(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  if (y === undefined || mo === undefined || d === undefined || h === undefined || mi === undefined) return null;
  return new Date(y, mo - 1, d, h, mi);
}

export function DateTimeField({ label, value, onChange, minimumDate, maximumDate, hint }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      <View style={[styles.row, { backgroundColor: theme.surfaceRaised, borderColor: theme.border }]}>
        <ThemedText type="defaultBold" style={styles.label}>
          {label}
        </ThemedText>
        {createElement('input', {
          type: 'datetime-local',
          'aria-label': label,
          step: 300,
          value: toInput(value),
          min: minimumDate ? toInput(minimumDate) : undefined,
          max: maximumDate ? toInput(maximumDate) : undefined,
          onChange: (e: { target: { value: string } }) => {
            const d = fromInput(e.target.value);
            if (d) onChange(d);
          },
          style: {
            font: 'inherit',
            fontSize: 16,
            color: theme.text,
            background: theme.surface,
            border: `1px solid ${theme.borderStrong}`,
            borderRadius: 10,
            padding: '10px 12px',
            width: '100%',
            boxSizing: 'border-box',
            colorScheme: 'light dark',
          },
        })}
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
    paddingVertical: Spacing.three,
    gap: Spacing.two,
  },
  label: {},
});
