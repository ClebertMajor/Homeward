import { StyleSheet, Text, type TextProps } from 'react-native';

import { Fonts, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type TextType = 'title' | 'heading' | 'default' | 'defaultBold' | 'small' | 'smallBold' | 'eyebrow' | 'code';

export type ThemedTextProps = TextProps & {
  type?: TextType;
  themeColor?: ThemeColor;
};

/** Text that follows the theme and scales with the iPhone's text-size setting (Dynamic Type). */
export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();
  return <Text style={[{ color: theme[themeColor ?? 'text'] }, styles[type], style]} {...rest} />;
}

// Sizes follow iOS text styles (Large Title 34, Title 3 ~22, Body 17, Subheadline 15).
// Phylax headings are big and light with tight tracking; labels above them are small caps ("eyebrow").
const styles = StyleSheet.create({
  title: { fontSize: 32, lineHeight: 38, fontWeight: '500', letterSpacing: -0.6 },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '600', letterSpacing: -0.3 },
  eyebrow: { fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  default: { fontSize: 17, lineHeight: 24, fontWeight: '400' },
  defaultBold: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
  small: { fontSize: 15, lineHeight: 20, fontWeight: '400' },
  smallBold: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  code: { fontFamily: Fonts?.mono, fontSize: 34, lineHeight: 42, fontWeight: '600', letterSpacing: 4 },
});
