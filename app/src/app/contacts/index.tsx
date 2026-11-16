// Emergency contacts: who gets a text if you send an SOS (only after they reply YES).
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { displayPhone, statusLabel } from '@/features/contacts/format';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError } from '@/services';

const MAX_CONTACTS = 5;

export default function ContactsScreen() {
  const theme = useTheme();
  const { profile, refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [contacts, mode] = await Promise.all([api.contacts.list(), api.contacts.smsMode()]);
    return { contacts, mode };
  }, []);
  const { data, error, loading, reload } = useFocusLoad(load);

  const missedOn = profile?.text_contacts_on_missed_check_in ?? false;

  async function toggleMissed() {
    setBusy(true);
    try {
      await api.contacts.setMissedCheckInTexts(!missedOn);
      await refreshProfile();
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <Screen hasHeader>
        {loading ? <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading contacts" /> : null}
        {error ? (
          <>
            <ThemedText themeColor="dangerText">{error}</ThemedText>
            <Button label="Try again" variant="secondary" onPress={() => void reload()} />
          </>
        ) : null}
      </Screen>
    );
  }

  const { contacts, mode } = data;
  const confirmed = contacts.filter((c) => c.status === 'confirmed').length;

  return (
    <Screen
      hasHeader
      onRefresh={reload}
      footer={
        contacts.length < MAX_CONTACTS ? (
          <Button label="Add a contact" icon="person.badge.plus" onPress={() => router.push('/contacts/new')} />
        ) : undefined
      }>
      <ThemedText themeColor="textSecondary">
        If you send an SOS, your confirmed contacts get a text with a link to where you are. They only get texts after they
        reply YES, and they can reply STOP anytime.
      </ThemedText>

      {mode === 'demo' ? (
        <View style={[styles.demo, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <ThemedText type="defaultBold">Demo mode</ThemedText>
          <ThemedText themeColor="textSecondary">
            No real texts are sent yet. Tap a contact to see the texts they’d get and to reply for them.
          </ThemedText>
        </View>
      ) : null}

      {contacts.length === 0 ? (
        <ThemedText themeColor="textSecondary">No emergency contacts yet. A parent, sibling, or friend back home works well.</ThemedText>
      ) : (
        <Section
          title={`Your contacts (${contacts.length} of ${MAX_CONTACTS})`}
          footer={confirmed === 0 ? 'Nobody has confirmed yet, so an SOS only goes to your night out for now.' : undefined}>
          {contacts.map((c) => (
            <Row
              key={c.id}
              title={c.name}
              subtitle={`${displayPhone(c.phone)} · ${statusLabel(c.status)}`}
              icon={c.status === 'confirmed' ? 'checkmark.circle.fill' : c.status === 'pending' ? 'hourglass' : 'nosign'}
              onPress={() => router.push({ pathname: '/contacts/[id]', params: { id: c.id } })}
              accessibilityHint={mode === 'demo' ? 'Shows their texts and options' : 'Shows options'}
            />
          ))}
        </Section>
      )}

      <Section
        title="Missed check-ins"
        footer="Off unless you turn it on. When it’s on, your confirmed contacts get a text if your night is told you missed a check-in.">
        <Row
          title="Text my contacts if I miss a check-in"
          detail={busy ? '…' : missedOn ? 'On' : 'Off'}
          icon="bell.badge"
          onPress={busy ? undefined : () => void toggleMissed()}
          accessibilityHint={missedOn ? 'Turns it off' : 'Turns it on'}
        />
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  demo: { gap: Spacing.one, padding: Spacing.three, borderRadius: Radius.md, borderWidth: StyleSheet.hairlineWidth },
});
