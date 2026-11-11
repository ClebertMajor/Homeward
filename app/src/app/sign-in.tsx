import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { AppInfo } from '@/config/app-info';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError } from '@/services';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignInScreen() {
  const theme = useTheme();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function sendCode() {
    if (!EMAIL_RE.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.auth.sendCode(email);
      if (step === 'code') setNotice('New code sent.');
      setStep('code');
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.auth.verifyCode(email, code);
      // Success: AuthProvider sees the new session and the router moves on.
    } catch (e) {
      setError(toApiError(e).message);
      setBusy(false);
    }
  }

  const footer =
    step === 'email' ? (
      <Button label="Send code" onPress={sendCode} busy={busy} />
    ) : (
      <>
        <Button label="Sign in" onPress={verify} busy={busy} disabled={code.length < 6} />
        <View style={styles.secondaryRow}>
          <View style={styles.flex}>
            <Button label="New code" variant="secondary" onPress={sendCode} disabled={busy} />
          </View>
          <View style={styles.flex}>
            <Button
              label="Change email"
              variant="secondary"
              onPress={() => {
                setStep('email');
                setCode('');
                setError(null);
                setNotice(null);
              }}
              disabled={busy}
            />
          </View>
        </View>
      </>
    );

  return (
    <Screen centered footer={footer}>
      <View style={[styles.badge, { backgroundColor: theme.surfaceRaised }]}>
        <Icon name="house.fill" size={32} color="primaryText" />
      </View>

      {step === 'email' ? (
        <View style={styles.block}>
          <ThemedText type="title" accessibilityRole="header">
            {AppInfo.displayName}
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            Look out for each other on nights out. Sign in or create an account with your email.
          </ThemedText>
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            error={error}
            hint="We’ll email you a sign-in code. No password needed."
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={sendCode}
          />
        </View>
      ) : (
        <View style={styles.block}>
          <ThemedText type="title" accessibilityRole="header">
            Check your email
          </ThemedText>
          <ThemedText themeColor="textSecondary">
            We sent a code to <ThemedText type="defaultBold">{email.trim()}</ThemedText>. It can take a minute. Check
            spam if you don’t see it.
          </ThemedText>
          <TextField
            label="Code"
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
            error={error}
            hint={notice ?? undefined}
            large
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={10}
            returnKeyType="done"
            onSubmitEditing={verify}
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: Spacing.three },
  badge: { width: 64, height: 64, borderRadius: Radius.lg, alignItems: 'center', justifyContent: 'center' },
  secondaryRow: { flexDirection: 'row', gap: Spacing.three },
});
