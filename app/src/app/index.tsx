// Temporary home screen for M1 step 2 (sign-in plumbing). Replaced by the
// groups screens in step 3.
import { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppInfo } from '@/config/app-info';
import { useAuth } from '@/features/auth/auth-provider';
import { api, toApiError } from '@/services';

export default function HomeScreen() {
  const { profile } = useAuth();
  const [busy, setBusy] = useState(false);

  function confirmDelete() {
    Alert.alert(
      'Delete your account?',
      'This removes your profile and takes you out of all your groups. It can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            api.profiles.deleteMyAccount().catch((e: unknown) => {
              Alert.alert('Couldn’t delete', toApiError(e).message);
              setBusy(false);
            });
          },
        },
      ],
    );
  }

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.container}>
        <ThemedText type="subtitle" accessibilityRole="header">
          {AppInfo.displayName}
        </ThemedText>
        <ThemedText>Hi {profile?.display_name}. You’re signed in. Groups are coming next.</ThemedText>
        <Button label="Sign out" variant="secondary" onPress={() => void api.auth.signOut()} disabled={busy} />
        <Button label="Delete account" variant="danger" onPress={confirmDelete} busy={busy} />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, padding: 24, gap: 16, justifyContent: 'center' },
});
