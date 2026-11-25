// Web dev preview only (never shipped): SF Symbols exist only on Apple devices, so the
// browser preview draws a rough text stand-in at the same size. iOS uses icon.tsx.
import type { SymbolViewProps } from 'expo-symbols';
import { Text, View } from 'react-native';

import type { ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  name: SymbolViewProps['name'];
  size?: number;
  color?: ThemeColor;
  accessibilityLabel?: string;
};

/** Stand-in glyphs, matched on the symbol name's first part ("house.fill" → "house"). */
const GLYPHS: Record<string, string> = {
  arrow: '↻',
  bell: '🔔︎',
  calendar: '▦',
  camera: '◉',
  car: '🚗︎',
  checkmark: '✓',
  chevron: '›',
  clock: '◷',
  envelope: '✉',
  exclamationmark: '⚠',
  hand: '✋︎',
  hourglass: '⌛︎',
  house: '⌂',
  key: '⚿',
  location: '➤',
  lock: '🔒︎',
  map: '⌖',
  mappin: '⌖',
  moon: '☾',
  pause: '❚❚',
  pencil: '✎',
  person: '☺',
  phone: '✆',
  plus: '+',
  rectangle: '⇥',
  sos: 'SOS',
  square: '⇪',
  stop: '■',
  ticket: '⎘',
  trash: '🗑︎',
  wifi: '⚠',
  xmark: '✕',
  zzz: 'z',
  list: '☰',
};

export function Icon({ name, size = 22, color = 'text', accessibilityLabel }: Props) {
  const theme = useTheme();
  const key = String(name).split('.')[0] ?? '';
  const glyph = String(name).includes('shield') ? '⛉' : (GLYPHS[key] ?? '•');
  return (
    <View
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}>
      <Text
        allowFontScaling={false}
        style={{
          color: theme[color],
          fontSize: glyph.length > 2 ? size * 0.38 : size * 0.8,
          lineHeight: size,
          fontWeight: '700',
        }}>
        {glyph}
      </Text>
    </View>
  );
}
