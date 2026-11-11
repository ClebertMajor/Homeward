import { SymbolView, type SymbolViewProps } from 'expo-symbols';

import type { ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  name: SymbolViewProps['name'];
  size?: number;
  color?: ThemeColor;
  /** Only set when the icon has no visible text next to it. */
  accessibilityLabel?: string;
};

/** SF Symbol icon. Decorative (hidden from VoiceOver) unless given a label. */
export function Icon({ name, size = 22, color = 'text', accessibilityLabel }: Props) {
  const theme = useTheme();
  const decorative = !accessibilityLabel;
  return (
    <SymbolView
      name={name}
      size={size}
      tintColor={theme[color]}
      accessible={!decorative}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'yes'}
      style={{ width: size, height: size }}
    />
  );
}
