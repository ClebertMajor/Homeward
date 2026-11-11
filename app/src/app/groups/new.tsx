import { router } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { api, toApiError } from '@/services';

export default function NewGroupScreen() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (!name.trim()) {
      setError('Give your group a name.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const group = await api.groups.create(name);
      router.dismiss();
      router.push({ pathname: '/groups/[id]', params: { id: group.id } });
    } catch (e) {
      setError(toApiError(e).message);
      setBusy(false);
    }
  }

  return (
    <Screen hasHeader footer={<Button label="Create group" onPress={create} busy={busy} />}>
      <ThemedText themeColor="textSecondary">
        You’ll be the owner. Next, you can share an invite code with your friends.
      </ThemedText>
      <TextField
        label="Group name"
        value={name}
        onChangeText={setName}
        error={error}
        placeholder="Friday crew"
        maxLength={50}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={create}
      />
    </Screen>
  );
}
