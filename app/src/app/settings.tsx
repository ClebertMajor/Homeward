import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { CampusPicker } from '@/components/campus-picker';
import { confirm } from '@/components/choose';
import { Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/features/auth/auth-provider';
import { useLocationSharing } from '@/features/location/location-sharing-provider';
import { api, toApiError, type Campus } from '@/services';

export default function SettingsScreen() {
  const { user, profile, refreshProfile } = useAuth();
  const sharing = useLocationSharing();
  const [name, setName] = useState(profile?.display_name ?? '');
  const [campusId, setCampusId] = useState<string | null>(profile?.campus_id ?? null);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.profiles.listCampuses().then(setCampuses, (e: unknown) => setError(toApiError(e).message));
  }, []);

  const dirty = name.trim() !== (profile?.display_name ?? '') || campusId !== profile?.campus_id;

  async function save() {
    if (!name.trim()) {
      setError('Add your first name or a nickname.');
      return;
    }
    if (!campusId) return;
    setBusy('save');
    setError(null);
    try {
      await api.profiles.update({ displayName: name, campusId });
      await refreshProfile();
      setSaved(true);
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(null);
    }
  }

  function deleteAccount() {
    confirm(
      'Delete your account?',
      'This deletes your profile, friends, and invites, and takes you out of any nights out. If you’re hosting, someone else becomes host. This can’t be undone.',
      'Delete account',
      () => {
        setBusy('delete');
        api.profiles.deleteMyAccount().catch((e: unknown) => {
          setBusy(null);
          Alert.alert('Couldn’t delete your account', toApiError(e).message);
        });
      },
    );
  }

  return (
    <Screen hasHeader>
      <View style={styles.block}>
        <TextField
          label="Your name"
          value={name}
          onChangeText={(t) => {
            setName(t);
            setSaved(false);
          }}
          error={error}
          hint={saved ? 'Saved.' : undefined}
          maxLength={40}
        />
        {campuses.length > 1 ? (
          <CampusPicker
            campuses={campuses}
            value={campusId}
            onChange={(id) => {
              setCampusId(id);
              setSaved(false);
            }}
          />
        ) : null}
        <Button label="Save changes" onPress={save} busy={busy === 'save'} disabled={!dirty} />
      </View>

      <Section title="Safety" footer="Emergency contacts get a text with your location if you send an SOS. Your Home fills in Uber and Lyft; only you can see it.">
        <Row title="Emergency contacts" icon="person.crop.circle.badge.exclamationmark" onPress={() => router.push('/contacts')} />
        <Row title="Home" subtitle="For “Get home” ride links" icon="house" onPress={() => router.push('/home-place')} />
      </Section>

      <Section
        title="Location"
        footer={
          sharing.sharingSessionIds.length > 0
            ? 'You’re sharing your location right now. This stops it everywhere and deletes your shared spots.'
            : 'You’re not sharing your location anywhere. You can turn it on from a night out.'
        }>
        <Row
          title="Stop sharing with everyone"
          icon="location.slash.fill"
          destructive
          onPress={() => void sharing.stopEverywhere()}
        />
      </Section>

      <Section title="Account">
        <Row title="Signed in as" subtitle={user?.email ?? undefined} />
        <Row title="Change password" icon="key" onPress={() => router.push('/change-password')} />
        <Row
          title="Sign out"
          icon="rectangle.portrait.and.arrow.right"
          accessibilityHint="Also stops sharing your location"
          onPress={() => void sharing.stopEverywhere().finally(() => void api.auth.signOut())}
        />
      </Section>

      <Section footer="Deleting your account removes your data from our servers right away.">
        <Row title="Delete account" icon="trash" destructive onPress={deleteAccount} />
      </Section>

      {busy === 'delete' ? (
        <ThemedText themeColor="textSecondary" accessibilityLiveRegion="polite">
          Deleting your account…
        </ThemedText>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.three },
});
