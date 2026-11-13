// New-password + confirm fields, shared by first-time setup and Settings → Change password.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { TextField } from '@/components/text-field';
import { Spacing } from '@/constants/theme';
import { api, toApiError } from '@/services';

import { MIN_PASSWORD_LENGTH, passwordProblem } from './password';

type Props = {
  submitLabel: string;
  onDone: () => void;
};

export function PasswordForm({ submitLabel, onDone }: Props) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const problem = passwordProblem(password, confirmation);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.auth.setPassword(password);
      onDone();
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.block}>
      <TextField
        label="New password"
        value={password}
        onChangeText={(t) => {
          setPassword(t);
          setError(null);
        }}
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        passwordRules={`minlength: ${MIN_PASSWORD_LENGTH};`}
        returnKeyType="next"
      />
      <TextField
        label="Type it again"
        value={confirmation}
        onChangeText={(t) => {
          setConfirmation(t);
          setError(null);
        }}
        error={error}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="done"
        onSubmitEditing={() => void save()}
      />
      <Button label={submitLabel} onPress={() => void save()} busy={busy} disabled={!password || !confirmation} />
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.three },
});
