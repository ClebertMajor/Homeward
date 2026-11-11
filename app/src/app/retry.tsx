import { useState } from 'react';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { useAuth } from '@/features/auth/auth-provider';
import { api } from '@/services';

export default function RetryScreen() {
  const { refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);

  return (
    <Screen
      centered
      footer={
        <>
          <Button
            label="Try again"
            busy={busy}
            onPress={() => {
              setBusy(true);
              void refreshProfile().finally(() => setBusy(false));
            }}
          />
          <Button label="Sign out" variant="secondary" onPress={() => void api.auth.signOut()} disabled={busy} />
        </>
      }>
      <Icon name="wifi.exclamationmark" size={40} color="textSecondary" />
      <ThemedText type="title" accessibilityRole="header">
        Can’t connect
      </ThemedText>
      <ThemedText themeColor="textSecondary">
        We couldn’t load your account. Check your signal or Wi-Fi and try again.
      </ThemedText>
    </Screen>
  );
}
