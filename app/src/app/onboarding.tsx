import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useAuth } from '@/features/auth/auth-provider';
import { formatBirthDateInput, parseBirthDate } from '@/features/auth/birth-date';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type Campus } from '@/services';

export default function OnboardingScreen() {
  const theme = useTheme();
  const { refreshProfile } = useAuth();
  const [name, setName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [campusId, setCampusId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.profiles
      .listCampuses()
      .then((list) => {
        setCampuses(list);
        if (list.length === 1 && list[0]) setCampusId(list[0].id);
      })
      .catch((e: unknown) => setError(toApiError(e).message));
  }, []);

  async function submit() {
    const iso = parseBirthDate(birthDate);
    if (!name.trim()) return setError('Add your first name or a nickname.');
    if (!iso) return setError('Enter your birth date as MM/DD/YYYY.');
    if (!campusId) return setError('Pick your campus.');
    setBusy(true);
    setError(null);
    try {
      await api.profiles.completeSignup({ displayName: name, birthDate: iso, campusId });
      await refreshProfile();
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
              About you
            </ThemedText>

            <TextField
              label="Name your friends will see"
              value={name}
              onChangeText={setName}
              maxLength={40}
              autoComplete="given-name"
              textContentType="givenName"
            />

            <TextField
              label="Birth date (MM/DD/YYYY)"
              value={birthDate}
              onChangeText={(t) => setBirthDate(formatBirthDateInput(t))}
              keyboardType="number-pad"
              placeholder="MM/DD/YYYY"
              accessibilityHint="Used only to confirm you're 18 or older. We don't save it."
            />
            <ThemedText type="small" themeColor="textSecondary">
              You must be 18 or older. We only use this to check your age and don’t save it.
            </ThemedText>

            <View style={styles.campuses} accessibilityRole="radiogroup" accessibilityLabel="Campus">
              <ThemedText type="smallBold">Campus</ThemedText>
              {campuses.map((c) => {
                const selected = c.id === campusId;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setCampusId(c.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={c.name}
                    style={[
                      styles.campus,
                      {
                        backgroundColor: theme.backgroundElement,
                        borderColor: selected ? '#2563EB' : 'transparent',
                      },
                    ]}>
                    <ThemedText>{c.name}</ThemedText>
                  </Pressable>
                );
              })}
            </View>

            {error ? (
              <ThemedText accessibilityLiveRegion="polite" style={styles.error}>
                {error}
              </ThemedText>
            ) : null}

            <Button label="Continue" onPress={submit} busy={busy} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flexGrow: 1, padding: 24, gap: 16, justifyContent: 'center' },
  campuses: { gap: 8 },
  campus: { minHeight: 56, borderRadius: 14, borderWidth: 2, paddingHorizontal: 16, justifyContent: 'center' },
  error: { color: '#DC2626' },
});
