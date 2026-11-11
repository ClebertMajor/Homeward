import { router } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { normalizeInviteCode } from '@/features/groups/format';
import { api, toApiError } from '@/services';

export default function JoinGroupScreen() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalized = normalizeInviteCode(code);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const groupId = await api.groups.join(normalized);
      router.dismiss();
      router.push({ pathname: '/groups/[id]', params: { id: groupId } });
    } catch (e) {
      setError(toApiError(e).message);
      setBusy(false);
    }
  }

  return (
    <Screen
      hasHeader
      footer={<Button label="Join group" onPress={join} busy={busy} disabled={normalized.length !== 8} />}>
      <ThemedText themeColor="textSecondary">
        Ask someone in the group for their 8-character invite code. Codes last 7 days.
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
