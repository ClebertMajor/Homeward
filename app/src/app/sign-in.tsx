import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { AppInfo } from '@/config/app-info';
import { api, toApiError } from '@/services';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignInScreen() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode() {
    if (!EMAIL_RE.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.auth.sendCode(email);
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
    try {
      await api.auth.verifyCode(email, code);
      // Success: AuthProvider sees the new session and the router moves on.
    } catch (e) {
      setError(toApiError(e).message);
      setBusy(false);
    }
  }

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <KeyboardAvoidingView behavior="padding" style={styles.flex}>
          <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
            <ThemedText type="subtitle" accessibilityRole="header">
              {AppInfo.displayName}
            </ThemedText>

            {step === 'email' ? (
              <>
                <ThemedText>Sign in or create an account with your email. We’ll send you a code.</ThemedText>
                <TextField
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  error={error}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  returnKeyType="send"
                  onSubmitEditing={sendCode}
                />
                <Button label="Send code" onPress={sendCode} busy={busy} />
              </>
            ) : (
              <>
                <ThemedText>Enter the code we sent to {email.trim()}.</ThemedText>
                <TextField
                  label="Code"
                  value={code}
                  onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
                  error={error}
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  autoComplete="one-time-code"
                  maxLength={10}
                  returnKeyType="done"
                  onSubmitEditing={verify}
                />
                <Button label="Sign in" onPress={verify} busy={busy} disabled={code.length < 6} />
                <Button label="Send a new code" variant="secondary" onPress={sendCode} disabled={busy} />
                <Button
                  label="Use a different email"
                  variant="secondary"
                  onPress={() => {
                    setStep('email');
                    setCode('');
                    setError(null);
                  }}
                  disabled={busy}
                />
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flexGrow: 1, padding: 24, gap: 16, justifyContent: 'center' },
});
