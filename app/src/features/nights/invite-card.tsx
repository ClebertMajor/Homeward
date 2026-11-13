// "Invite people" card on the night screen: your personal code, share, invite friends.
import { router } from 'expo-router';
import { Share, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { AppInfo } from '@/config/app-info';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { NightRole } from '@/services';

import { codeHint, displayInviteCode, MAX_PEOPLE, shareMessage, spokenInviteCode } from './format';

type Props = {
  sessionId: string;
  title: string;
  myRole: NightRole;
  code: string | null;
  peopleCount: number;
};

export function InviteCard({ sessionId, title, myRole, code, peopleCount }: Props) {
  const theme = useTheme();
  const full = peopleCount >= MAX_PEOPLE;

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <ThemedText type="heading" accessibilityRole="header">
        Invite people
      </ThemedText>
      {full ? (
        <ThemedText themeColor="textSecondary">This night is full ({MAX_PEOPLE} people).</ThemedText>
      ) : (
        <>
          {code ? (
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
          ) : null}
          <ThemedText themeColor="textSecondary">{codeHint(myRole)}</ThemedText>
          {code ? (
            <Button
              label="Share my code"
              icon="square.and.arrow.up"
              onPress={() => void Share.share({ message: shareMessage(AppInfo.displayName, title, code) })}
            />
          ) : null}
          <Button
            label="Invite friends"
            icon="person.badge.plus"
            variant="secondary"
            onPress={() => router.push({ pathname: '/invite/[id]', params: { id: sessionId } })}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg },
  codeBox: { borderRadius: Radius.md, paddingVertical: Spacing.three, alignItems: 'center', gap: Spacing.one },
});
