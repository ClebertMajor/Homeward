import { router } from 'expo-router';
import { Alert } from 'react-native';

import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { PasswordForm } from '@/features/auth/password-form';

export default function ChangePasswordScreen() {
  return (
    <Screen hasHeader>
      <ThemedText themeColor="textSecondary">
        Pick a new password for signing in. Forgot your old one? You’re fine: you’re already signed in.
      </ThemedText>
      <PasswordForm
        submitLabel="Change password"
        onDone={() => {
          Alert.alert('Password changed', 'Use your new password next time you sign in.');
          router.back();
        }}
      />
    </Screen>
  );
}
