import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { CampusPicker } from '@/components/campus-picker';
import { IconTile } from '@/components/list';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { formatBirthDateInput, parseBirthDate } from '@/features/auth/birth-date';
import { normalizeUsPhone } from '@/features/contacts/format';
import { api, toApiError, type Campus } from '@/services';

type FieldErrors = { name?: string; birthDate?: string; phone?: string; campus?: string; form?: string };

export default function OnboardingScreen() {
  const { refreshProfile } = useAuth();
  const [name, setName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [phone, setPhone] = useState('');
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [campusId, setCampusId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    api.profiles.listCampuses().then(
      (list) => {
        setCampuses(list);
        if (list.length === 1 && list[0]) setCampusId(list[0].id);
      },
      (e: unknown) => setErrors({ form: toApiError(e).message }),
    );
  }, []);

  async function submit() {
    const iso = parseBirthDate(birthDate);
    const next: FieldErrors = {};
    if (!name.trim()) next.name = 'Add your first name or a nickname.';
    if (!iso) next.birthDate = 'Enter your birth date as MM/DD/YYYY.';
    if (!campusId) next.campus = 'Pick your campus.';
    const e164 = phone.trim() ? normalizeUsPhone(phone) : null;
    if (phone.trim() && !e164) next.phone = 'Enter a US mobile number with area code, or leave it blank.';
    setErrors(next);
    if (!iso || !campusId || Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      await api.profiles.completeSignup({ displayName: name, birthDate: iso, campusId });
      // Optional, and you can add it later in Settings, so a failure here doesn't stop signup.
      if (e164) await api.profiles.setMyPhone(e164).catch(() => undefined);
      await refreshProfile();
    } catch (e) {
      const err = toApiError(e);
      if (err.code === 'age_requirement_not_met' || err.code === 'invalid_birth_date') {
        setErrors({ birthDate: err.message });
      } else {
        setErrors({ form: err.message });
      }
      setBusy(false);
    }
  }

  return (
    <Screen footer={<Button label="Continue" onPress={submit} busy={busy} />}>
      <View style={styles.block}>
        <IconTile name="checkmark.shield.fill" size={56} />
        <ThemedText type="title" accessibilityRole="header">
          About you
        </ThemedText>
      </View>

      <TextField
        label="Your name"
        value={name}
        onChangeText={setName}
        error={errors.name}
        maxLength={40}
        autoComplete="given-name"
        textContentType="givenName"
        returnKeyType="next"
      />

      <TextField
        label="Birth date"
        value={birthDate}
        onChangeText={(t) => setBirthDate(formatBirthDateInput(t))}
        error={errors.birthDate}
        hint="18+ only. Used to check your age, never saved."
        keyboardType="number-pad"
        placeholder="MM/DD/YYYY"
        autoComplete="birthdate-full"
      />

      <TextField
        label="Your mobile number (optional)"
        value={phone}
        onChangeText={setPhone}
        error={errors.phone}
        hint="Only shared with your night if you send an SOS, so they can call you."
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
      />

      <View style={styles.block}>
        <CampusPicker campuses={campuses} value={campusId} onChange={setCampusId} />
        {errors.campus ? (
          <ThemedText type="small" themeColor="dangerText">
            {errors.campus}
          </ThemedText>
        ) : null}
      </View>

      {errors.form ? (
        <ThemedText themeColor="dangerText" accessibilityLiveRegion="polite">
          {errors.form}
        </ThemedText>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.two },
});
