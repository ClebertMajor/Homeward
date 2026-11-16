// Your personal invite code, shown at the top of the Invite screen (opened from the night's
// "Invite people" button), with a share button.
import { Share, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { AppInfo } from '@/config/app-info';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { NightRole } from '@/services';

import { codeHint, displayInviteCode, shareMessage, spokenInviteCode } from './format';

type Props = {
  title: string;
  myRole: NightRole;
  code: string;
};

export function InviteCodeCard({ title, myRole, code }: Props) {
  const theme = useTheme();

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <View
        accessible
        accessibilityLabel={`Your invite code: ${spokenInviteCode(code)}`}
        style={[styles.codeBox, { backgroundColor: theme.surfaceRaised }]}>
        <ThemedText type="small" themeColor="textSecondary">
          Your code
        </ThemedText>
        <ThemedText type="code" selectable>
          {displayInviteCode(code)}
        </ThemedText>
      </View>
      <ThemedText themeColor="textSecondary">{codeHint(myRole)}</ThemedText>
      <Button
        label="Share my code"
        icon="square.and.arrow.up"
        onPress={() => void Share.share({ message: shareMessage(AppInfo.displayName, title, code) })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg },
  codeBox: { borderRadius: Radius.md, paddingVertical: Spacing.three, alignItems: 'center', gap: Spacing.one },
});
