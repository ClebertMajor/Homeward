// One emergency contact: status, resend / remove, and (demo mode) the texts they'd get,
// with buttons to reply as them. Demo replies go through the same server handler a real
// text reply will, and are refused once real texting is on.
import { Redirect, router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { confirm } from '@/components/choose';
import { Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { displayPhone, messageLabel, statusDetail, statusLabel } from '@/features/contacts/format';
import { formatTime } from '@/features/plans/format';
import { useFocusLoad } from '@/hooks/use-focus-load';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type ContactStatus } from '@/services';
import { Features } from '@/config/features';

/** Which replies make sense for each status. */
function repliesFor(status: ContactStatus): string[] {
  switch (status) {
    case 'pending':
      return ['YES', 'STOP'];
    case 'confirmed':
      return ['STOP', 'HELP'];
    case 'opted_out':
      return ['START'];
  }
}

function ContactScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [contacts, mode] = await Promise.all([api.contacts.list(), api.contacts.smsMode()]);
    const contact = contacts.find((c) => c.id === id) ?? null;
    const messages = contact && mode === 'demo' ? await api.contacts.messages(id) : [];
    return { contact, mode, messages };
  }, [id]);
  const { data, error, reload } = useFocusLoad(load);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    try {
      await action();
    } catch (e) {
      Alert.alert('That didn’t work', toApiError(e).message);
    } finally {
      setBusy(null);
      void reload();
    }
  }

  if (!data?.contact) {
    return (
      <Screen hasHeader>
        {data ? (
          <ThemedText themeColor="textSecondary">This contact isn’t there anymore.</ThemedText>
        ) : error ? (
          <ThemedText themeColor="dangerText">{error}</ThemedText>
        ) : (
          <ActivityIndicator color={theme.textSecondary} accessibilityLabel="Loading" />
        )}
      </Screen>
    );
  }

  const { contact, mode, messages } = data;

  return (
    <Screen hasHeader onRefresh={reload}>
      <Stack.Screen options={{ title: contact.name }} />

      <View style={[styles.card, { backgroundColor: theme.surface }]} accessible>
        <ThemedText type="heading">{statusLabel(contact.status)}</ThemedText>
        <ThemedText themeColor="textSecondary">{displayPhone(contact.phone)}</ThemedText>
        <ThemedText themeColor="textSecondary">{statusDetail(contact)}</ThemedText>
      </View>

      {mode === 'demo' ? (
        <>
          <ThemedText type="smallBold" themeColor="textSecondary" accessibilityRole="header">
            Demo inbox: what {contact.name} would get
          </ThemedText>
          {messages.length === 0 ? (
            <ThemedText themeColor="textSecondary">No texts yet.</ThemedText>
          ) : (
            <View style={styles.thread}>
              {messages.map((m) => {
                const theirs = m.direction === 'inbound';
                return (
                  <View
                    key={m.id}
                    accessible
                    accessibilityLabel={`${theirs ? `${contact.name} replied` : `Text to ${contact.name}`}, ${formatTime(m.createdAt)}: ${m.body}`}
                    style={[
                      styles.bubble,
                      theirs ? styles.theirs : styles.ours,
                      { backgroundColor: theirs ? theme.primary : theme.surface },
                    ]}>
                    <ThemedText type="smallBold" themeColor={theirs ? 'onPrimary' : 'textSecondary'}>
                      {messageLabel(m.kind, m.direction)} · {formatTime(m.createdAt)}
                    </ThemedText>
                    <ThemedText themeColor={theirs ? 'onPrimary' : 'text'}>{m.body}</ThemedText>
                    {m.linkToken ? (
                      <Button
                        label="Open the link"
                        icon="map"
                        variant="secondary"
                        onPress={() => router.push({ pathname: '/track/[token]', params: { token: m.linkToken ?? '' } })}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}

          <Section title={`Reply as ${contact.name} (demo)`} footer="These go through the same rules a real text reply will.">
            {repliesFor(contact.status).map((word) => (
              <Row
                key={word}
                title={`Reply ${word}`}
                icon={word === 'STOP' ? 'nosign' : word === 'YES' || word === 'START' ? 'checkmark.circle' : 'questionmark.circle'}
                onPress={busy ? undefined : () => void run(word, () => api.contacts.demoReply(contact.id, word))}
              />
            ))}
          </Section>
        </>
      ) : null}

      <Section>
        {contact.status === 'pending' ? (
          <Row
            title="Send the consent text again"
            icon="arrow.clockwise"
            onPress={busy ? undefined : () => void run('resend', () => api.contacts.resendConsent(contact.id))}
          />
        ) : null}
        <Row
          title={`Remove ${contact.name}`}
          icon="trash"
          destructive
          onPress={() =>
            confirm(`Remove ${contact.name}?`, 'They won’t get any more texts about you.', 'Remove', () =>
              void api.contacts.remove(contact.id).then(
                () => router.back(),
                (e: unknown) => Alert.alert('That didn’t work', toApiError(e).message),
              ),
            )
          }
        />
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.one, padding: Spacing.four, borderRadius: Radius.lg },
  thread: { gap: Spacing.two },
  bubble: { gap: Spacing.one, padding: Spacing.three, borderRadius: Radius.lg, maxWidth: '88%' },
  ours: { alignSelf: 'flex-start', borderBottomLeftRadius: Radius.sm },
  theirs: { alignSelf: 'flex-end', borderBottomRightRadius: Radius.sm },
});

/** Emergency contacts are switched off (see config/features.ts): old links go Home. */
export default function ContactScreenGate() {
  return Features.emergencyContacts ? <ContactScreen /> : <Redirect href="/" />;
}
