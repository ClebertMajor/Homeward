import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeroRings, Wordmark } from '@/components/brand';
import { Button, LinkButton } from '@/components/button';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Radius, Spacing, TapTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError } from '@/services';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The two tabs at the top of the form. "Sign up" is the emailed-code path (it creates the account). */
const MODES = [
  { step: 'email', label: 'Sign up' },
  { step: 'password', label: 'Log in' },
] as const;

/** Where the decorative friend bubbles sit on the hero. */
const BUBBLES = [
  { initials: 'AR', spot: { top: 0, right: 8 } },
  { initials: 'MA', spot: { top: 30, right: 96 } },
  { initials: 'JT', spot: { top: 62, right: 30 } },
] as const;

export default function SignInScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  // 'password' is the default; 'email' → 'code' is the emailed-code path (new users, forgot password).
  const [step, setStep] = useState<'password' | 'email' | 'code'>('password');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Came to the code step from "Forgot password?" rather than "Sign up".
  const [forgot, setForgot] = useState(false);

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

  async function signInWithPassword() {
    if (!EMAIL_RE.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.auth.signInWithPassword(email, password);
      // Success: AuthProvider sees the new session and the router moves on.
    } catch (e) {
      setError(toApiError(e).message);
      setBusy(false);
    }
  }

  function goTo(next: 'password' | 'email', fromForgot = false) {
    setForgot(fromForgot);
    setStep(next);
    setCode('');
    setPassword('');
    setError(null);
    setNotice(null);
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

  const actions =
    step === 'password' ? (
      <>
        <Button label="Log in" onPress={() => void signInWithPassword()} busy={busy} />
        <LinkButton
          label="Forgot password?"
          onPress={() => goTo('email', true)}
          disabled={busy}
          accessibilityHint="Sign in with an emailed code instead"
        />
      </>
    ) : step === 'email' ? (
      <Button label="Email me a code" icon="envelope" onPress={sendCode} busy={busy} />
    ) : (
      <>
        <Button label="Continue" onPress={verify} busy={busy} disabled={code.length < 6} />
        <View style={styles.secondaryRow}>
          <View style={styles.flex}>
            <Button label="New code" variant="secondary" onPress={sendCode} disabled={busy} />
          </View>
          <View style={styles.flex}>
            <Button label="Change email" variant="secondary" onPress={() => goTo('email')} disabled={busy} />
          </View>
        </View>
      </>
    );

  return (
    <View style={[styles.flex, { backgroundColor: theme.hero }]}>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="never">
          {/* Green brand panel */}
          <View style={[styles.hero, { paddingTop: insets.top + Spacing.four }]}>
            <HeroRings size={340} style={styles.rings} />
            <View style={styles.bubbles} importantForAccessibility="no-hide-descendants" pointerEvents="none">
              {BUBBLES.map(({ initials, spot }) => (
                <View key={initials} style={[styles.bubble, spot, { backgroundColor: theme.peopleBg, borderColor: theme.onHero }]}>
                  <ThemedText type="smallBold" themeColor="peopleText" allowFontScaling={false}>
                    {initials}
                  </ThemedText>
                  <View style={[styles.bubbleDot, { backgroundColor: theme.online, borderColor: theme.onHero }]} />
                </View>
              ))}
            </View>
            <View style={styles.inner}>
              <Wordmark size={34} inverted />
              <View style={styles.tagline}>
                <ThemedText type="title" themeColor="onHero" style={styles.headline}>
                  {'Go together.\nGet home together.'}
                </ThemedText>
                <ThemedText themeColor="onHeroMuted">Look out for each other on nights out.</ThemedText>
              </View>
            </View>
          </View>

          {/* White sheet with the form */}
          <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: insets.bottom + Spacing.four }]}>
            <View style={[styles.inner, styles.form]}>
              {step !== 'code' ? (
                <View style={[styles.segment, { backgroundColor: theme.surfaceRaised }]} accessibilityRole="tablist">
                  {MODES.map((mode) => {
                    const selected = step === mode.step;
                    return (
                      <Pressable
                        key={mode.step}
                        onPress={() => {
                          if (!selected) goTo(mode.step);
                        }}
                        disabled={busy}
                        accessibilityRole="tab"
                        accessibilityLabel={mode.label}
                        accessibilityState={{ selected }}
                        style={[
                          styles.segmentItem,
                          selected && [styles.segmentSelected, { backgroundColor: theme.surface, shadowColor: theme.text }],
                        ]}>
                        <ThemedText type="defaultBold" themeColor={selected ? 'primaryText' : 'textSecondary'}>
                          {mode.label}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {step === 'password' ? (
                <View style={styles.block}>
                  <View style={styles.titleBlock}>
                    <ThemedText type="title" accessibilityRole="header">
                      Welcome back
                    </ThemedText>
                  </View>
                  <TextField
                    label="Email"
                    icon="envelope"
                    value={email}
                    onChangeText={setEmail}
                    placeholder="you@school.edu"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    keyboardType="email-address"
                    textContentType="username"
                    returnKeyType="next"
                  />
                  <TextField
                    label="Password"
                    icon="lock"
                    value={password}
                    onChangeText={setPassword}
                    error={error}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="current-password"
                    textContentType="password"
                    returnKeyType="go"
                    onSubmitEditing={() => void signInWithPassword()}
                  />
                </View>
              ) : step === 'email' ? (
                <View style={styles.block}>
                  <View style={styles.titleBlock}>
                    <ThemedText type="title" accessibilityRole="header">
                      {forgot ? 'Get a sign-in code' : 'Join your campus'}
                    </ThemedText>
                    <ThemedText themeColor="textSecondary">
                      {forgot ? 'Set a new password once you’re in.' : '18+ only.'}
                    </ThemedText>
                  </View>
                  <TextField
                    label="Email"
                    icon="envelope"
                    value={email}
                    onChangeText={setEmail}
                    error={error}
                    placeholder="you@school.edu"
                    hint="We’ll email you a 6-digit code."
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
                  <View style={styles.titleBlock}>
                    <ThemedText type="title" accessibilityRole="header">
                      Check your email
                    </ThemedText>
                    <ThemedText themeColor="textSecondary">
                      Sent to <ThemedText type="defaultBold">{email.trim()}</ThemedText>. Check spam if it’s not there.
                    </ThemedText>
                  </View>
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

              <View style={styles.actions}>{actions}</View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  inner: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  hero: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.five + Spacing.three, overflow: 'hidden' },
  rings: { top: -40, right: -120 },
  bubbles: { position: 'absolute', top: 72, right: Spacing.four, width: 160, height: 116 },
  bubble: {
    position: 'absolute',
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleDot: { position: 'absolute', right: -1, bottom: -1, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  tagline: { gap: Spacing.two, paddingTop: 150 },
  headline: { fontSize: 34, lineHeight: 40 },
  sheet: {
    flexGrow: 1,
    marginTop: -Spacing.four,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
  },
  form: { gap: Spacing.four },
  segment: { flexDirection: 'row', borderRadius: Radius.md, padding: 4 },
  segmentItem: { flex: 1, minHeight: TapTarget - 8, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.sm },
  segmentSelected: { shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  block: { gap: Spacing.three },
  titleBlock: { gap: Spacing.one },
  actions: { gap: Spacing.two },
  secondaryRow: { flexDirection: 'row', gap: Spacing.three },
});
