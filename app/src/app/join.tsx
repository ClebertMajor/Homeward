import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { normalizeInviteCode } from '@/features/nights/format';
import { api, toApiError } from '@/services';

export default function JoinWithCodeScreen() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalized = normalizeInviteCode(code);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.invites.joinWithCode(normalized);
      router.dismiss();
      if (result.status === 'requested') {
        Alert.alert('Request sent', 'You’re in once the host says yes.');
      }
      router.push({ pathname: '/sessions/[id]', params: { id: result.sessionId } });
    } catch (e) {
      setError(toApiError(e).message);
      setBusy(false);
    }
  }

  return (
    <Screen
      hasHeader
      footer={<Button label="Join" onPress={() => void join()} busy={busy} disabled={normalized.length !== 8} />}>
      <ThemedText themeColor="textSecondary">
        Enter the 8-character code from a friend.
      </ThemedText>
      <TextField
        label="Invite code"
        value={code}
        onChangeText={(t) => setCode(t.toUpperCase())}
        error={error}
        large
        placeholder="ABCD EFGH"
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={12}
        autoFocus
        returnKeyType="join"
        onSubmitEditing={() => {
          if (normalized.length === 8) void join();
        }}
      />
    </Screen>
  );
}
