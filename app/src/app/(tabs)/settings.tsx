import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { StatusPill } from '@/components/brand';
import { Button } from '@/components/button';
import { CampusPicker } from '@/components/campus-picker';
import { choose, confirm } from '@/components/choose';
import { Icon } from '@/components/icon';
import { Avatar, Row, Section } from '@/components/list';
import { Screen } from '@/components/screen';
import { TextField } from '@/components/text-field';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { Features } from '@/config/features';
import { useAuth } from '@/features/auth/auth-provider';
import { useLocationSharing } from '@/features/location/location-sharing-provider';
import {
  AVATAR_COLORS,
  AVATAR_TONES,
  bioCharsLeft,
  isAvatarColor,
  normalizeBio,
  type AvatarColor,
} from '@/features/profile/format';
import { pickProfilePhoto } from '@/features/profile/pick-photo';
import { useMyPhotoUrl } from '@/features/profile/use-my-photo';
import { useTheme } from '@/hooks/use-theme';
import { api, toApiError, type Campus } from '@/services';

export default function SettingsScreen() {
  const theme = useTheme();
  const { user, profile, refreshProfile } = useAuth();
  const sharing = useLocationSharing();
  const [name, setName] = useState(profile?.display_name ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const savedColor = isAvatarColor(profile?.avatar_color) ? profile.avatar_color : null;
  const [color, setColor] = useState<AvatarColor | null>(savedColor);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [campusId, setCampusId] = useState<string | null>(profile?.campus_id ?? null);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.profiles.listCampuses().then(setCampuses, (e: unknown) => setError(toApiError(e).message));
  }, []);

  const photoPath = profile?.avatar_path ?? null;
  const photoUrl = useMyPhotoUrl(photoPath);

  const nameDirty = name.trim() !== (profile?.display_name ?? '') || campusId !== profile?.campus_id;
  const detailsDirty = normalizeBio(bio) !== (profile?.bio ?? null) || color !== savedColor;
  const dirty = nameDirty || detailsDirty;
  const charsLeft = bioCharsLeft(bio);

  async function save() {
    if (!name.trim()) {
      setError('Add your first name or a nickname.');
      return;
    }
    if (!campusId) return;
    if (charsLeft < 0) return;
    setBusy('save');
    setError(null);
    try {
      if (nameDirty) await api.profiles.update({ displayName: name, campusId });
      if (detailsDirty) await api.profiles.updateDetails({ bio: normalizeBio(bio), avatarColor: color });
      await refreshProfile();
      setSaved(true);
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(null);
    }
  }

  async function changePhoto() {
    const picked = await pickProfilePhoto();
    if (!picked) return;
    setPhotoBusy(true);
    try {
      await api.profiles.setPhoto(picked);
      await refreshProfile();
    } catch (e) {
      Alert.alert('Couldn’t update your photo', toApiError(e).message);
    } finally {
      setPhotoBusy(false);
    }
  }

  function removePhoto() {
    setPhotoBusy(true);
    api.profiles
      .removePhoto()
      .then(() => refreshProfile())
      .catch((e: unknown) => Alert.alert('Couldn’t remove your photo', toApiError(e).message))
      .finally(() => setPhotoBusy(false));
  }

  function photoOptions() {
    if (!photoPath) {
      void changePhoto();
      return;
    }
    choose('Profile photo', [
      { label: 'Choose a new photo', onPress: () => void changePhoto() },
      { label: 'Remove photo', destructive: true, onPress: removePhoto },
    ]);
  }

  function deleteAccount() {
    confirm(
      'Delete your account?',
      'Your profile, photo, friends and invites are deleted. This can’t be undone.',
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

  const campus = campuses.find((c) => c.id === profile?.campus_id);

  return (
    <Screen sky inTabs hasHeader>
      <View style={styles.profile}>
        <Pressable
          onPress={photoOptions}
          disabled={photoBusy}
          accessibilityRole="button"
          accessibilityLabel={photoPath ? 'Change or remove your profile photo' : 'Add a profile photo'}
          style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
          <Avatar name={profile?.display_name ?? '?'} size={96} color={color} photoUrl={photoUrl} />
          <View style={[styles.editBadge, { backgroundColor: theme.primary, borderColor: theme.background }]}>
            {photoBusy ? (
              <ActivityIndicator size="small" color={theme.onPrimary} />
            ) : (
              <Icon name={photoPath ? 'pencil' : 'camera.fill'} size={14} color="onPrimary" />
            )}
          </View>
        </Pressable>
        <ThemedText type="heading" accessibilityRole="header">
          {profile?.display_name ?? 'Your profile'}
        </ThemedText>
        {profile?.bio ? (
          <ThemedText themeColor="textSecondary" style={styles.center}>
            {profile.bio}
          </ThemedText>
        ) : null}
        {campus ? (
          <View>
            <StatusPill label={campus.short_name} tone="people" />
          </View>
        ) : null}
      </View>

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
        <TextField
          label="Status"
          value={bio}
          onChangeText={(t) => {
            setBio(t);
            setSaved(false);
          }}
          placeholder="Out at Tigerland tonight"
          hint={charsLeft < 20 ? `${Math.max(charsLeft, 0)} left` : 'Friends and people in your nights see this.'}
          error={charsLeft < 0 ? 'Keep it to 80 characters.' : null}
          maxLength={100}
          returnKeyType="done"
        />
        {!photoPath ? (
          <View style={styles.colors}>
            <ThemedText type="smallBold">Color</ThemedText>
            <View style={styles.swatches} accessibilityRole="radiogroup">
              {AVATAR_COLORS.map((c) => {
                const selected = color === c;
                return (
                  <Pressable
                    key={c}
                    onPress={() => {
                      setColor(selected ? null : c);
                      setSaved(false);
                    }}
                    accessibilityRole="radio"
                    accessibilityLabel={AVATAR_TONES[c].label}
                    accessibilityState={{ selected }}
                    hitSlop={4}
                    style={[styles.swatchRing, { borderColor: selected ? theme.primaryText : 'transparent' }]}>
                    <View style={[styles.swatch, { backgroundColor: theme[AVATAR_TONES[c].bg] }]}>
                      {selected ? <Icon name="checkmark" size={14} color={AVATAR_TONES[c].ink} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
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
        {dirty || busy === 'save' ? (
          <Button label="Save" onPress={save} busy={busy === 'save'} disabled={charsLeft < 0} />
        ) : null}
      </View>

      <Section title="Safety">
        {Features.emergencyContacts ? (
          <Row title="Emergency contacts" icon="person.crop.circle.badge.exclamationmark" onPress={() => router.push('/contacts')} />
        ) : null}
        <Row title="Home" subtitle="Used for rides home" icon="house" onPress={() => router.push('/home-place')} />
        <Row
          title="Your phone number"
          subtitle="So your night can call you during an SOS"
          icon="phone"
          onPress={() => router.push('/my-phone')}
        />
      </Section>

      <Section title="Location">
        <Row
          title="Stop sharing with everyone"
          subtitle={sharing.sharingSessionIds.length > 0 ? 'Sharing now' : 'Not sharing'}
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

      <Section>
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
  profile: { alignItems: 'center', gap: Spacing.two, paddingTop: Spacing.two },
  center: { textAlign: 'center' },
  editBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  block: { gap: Spacing.three },
  colors: { gap: Spacing.two },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, justifyContent: 'space-between' },
  swatchRing: { width: 38, height: 38, borderRadius: Radius.pill, borderWidth: 2, padding: 3 },
  swatch: { flex: 1, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
});
