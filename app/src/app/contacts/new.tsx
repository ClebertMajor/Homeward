// Add an emergency contact. They get a consent text right away.
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { normalizeUsPhone } from '@/features/contacts/format';
import { api, toApiError } from '@/services';
import { Features } from '@/config/features';

function NewContactScreen() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add() {
    const e164 = normalizeUsPhone(phone);
    if (!name.trim()) return setError('Add their name.');
    if (!e164) return setError('Enter a US mobile number with area code, like (225) 555-0123.');
    setBusy(true);
    setError(null);
    try {
      const contact = await api.contacts.add(name.trim(), e164);
      router.replace({ pathname: '/contacts/[id]', params: { id: contact.id } });
    } catch (e) {
      setError(toApiError(e).message);
      setBusy(false);
    }
  }

  return (
    <Screen hasHeader footer={<Button label="Add and text them" onPress={() => void add()} busy={busy} />}>
      <View style={styles.block}>
        <TextField label="Their name" value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" textContentType="name" />
        <TextField
          label="Mobile number"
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
        They’ll get one text asking to confirm. Nothing else is sent until they reply YES.
      </ThemedText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.three },
});

/** Emergency contacts are switched off (see config/features.ts): old links go Home. */
export default function NewContactScreenGate() {
  return Features.emergencyContacts ? <NewContactScreen /> : <Redirect href="/" />;
}
