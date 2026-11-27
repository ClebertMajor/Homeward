// Shown once after signing in with a code if you haven't chosen a password yet.
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { PasswordForm } from '@/features/auth/password-form';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services';

export default function SetPasswordScreen() {
  const theme = useTheme();
  return (
    <Screen centered>
      <View style={[styles.badge, { backgroundColor: theme.surfaceRaised }]}>
        <Icon name="key.fill" size={32} color="primaryText" />
      </View>
      <View style={styles.block}>
        <ThemedText type="title" accessibilityRole="header">
          Create a password
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          Next time, sign in with your email and this password. You can still get a code by email if you forget it.
        </ThemedText>
      </View>
      {/* On success the auth state updates and the router moves on by itself. */}
      <PasswordForm submitLabel="Save password" onDone={() => undefined} />
      {/* In the page (not the footer), so it stays under "Save password" instead of riding up with the keyboard. */}
      <Button label="Sign out" variant="secondary" onPress={() => void api.auth.signOut()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.three },
  badge: { width: 64, height: 64, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
});
