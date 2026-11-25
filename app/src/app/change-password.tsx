import { router } from 'expo-router';
import { Alert } from 'react-native';

import { Screen } from '@/components/screen';
import { PasswordForm } from '@/features/auth/password-form';

export default function ChangePasswordScreen() {
  return (
    <Screen hasHeader>
      <PasswordForm
        submitLabel="Change password"
        onDone={() => {
          Alert.alert('Password changed');
          router.back();
        }}
      />
    </Screen>
  );
}
