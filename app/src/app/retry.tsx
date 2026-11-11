import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/features/auth/auth-provider';

export default function RetryScreen() {
  const { refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.container}>
        <ThemedText type="subtitle" accessibilityRole="header">
          Can’t connect
        </ThemedText>
        <ThemedText>We couldn’t load your account. Check your connection and try again.</ThemedText>
        <Button
          label="Try again"
          busy={busy}
          onPress={() => {
            setBusy(true);
            void refreshProfile().finally(() => setBusy(false));
          }}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, padding: 24, gap: 16, justifyContent: 'center' },
});
