// Your phone number, so people in your night can call you when you send an SOS.
// Optional. Nobody sees it unless your SOS is open and they're in that night.
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { displayPhone, normalizeUsPhone } from '@/features/contacts/format';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError } from '@/services';

export default function MyPhoneScreen() {
  const theme = useTheme();
  const load = useCallback(() => api.profiles.getMyPhone(), []);
  const { data: saved, error } = useFocusLoad(load);

  if (saved === undefined) {
    return (
      <Screen hasHeader>
        {error ? (
          <ThemedText themeColor="dangerText">{error}</ThemedText>
        ) : (
          <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" />
        )}
      </Screen>
    );
  }
  return <PhoneForm saved={saved} />;
}

function PhoneForm({ saved }: { saved: string | null }) {
  const [phone, setPhone] = useState(saved ? displayPhone(saved) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);

  async function save(value: string | null, kind: 'save' | 'remove') {
    setBusy(kind);
    setError(null);
    try {
      await api.profiles.setMyPhone(value);
      router.back();
    } catch (e) {
      setError(toApiError(e).message);
      setBusy(null);
    }
  }

  function submit() {
    const e164 = normalizeUsPhone(phone);
    if (!e164) return setError('Enter a US mobile number with area code, like (225) 555-0123.');
    void save(e164, 'save');
  }

  return (
    <Screen hasHeader footer={<Button label="Save" onPress={submit} busy={busy === 'save'} disabled={busy !== null} />}>
      <View style={styles.block}>
        <TextField
          label="Your mobile number"
          value={phone}
          onChangeText={(t) => {
            setPhone(t);
            setError(null);
          }}
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          hint="US numbers only for now."
          error={error}
        />
      </View>
      <ThemedText themeColor="textSecondary">
        If you send an SOS, people in that night can tap “Calling them” to call you. Nobody else sees your
        number, and they stop seeing it once your SOS is over.
      </ThemedText>
      {saved ? (
        <Button
          label="Remove my number"
          variant="secondary"
          onPress={() => void save(null, 'remove')}
          busy={busy === 'remove'}
          disabled={busy !== null}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.three },
});
