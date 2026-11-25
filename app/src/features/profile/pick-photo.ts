// Picks a square-cropped photo from the library for a profile picture.
// iOS's photo picker runs outside the app, so no library permission is needed to pick.
import * as ImagePicker from 'expo-image-picker';

export async function pickProfilePhoto(): Promise<{ uri: string; mimeType: string | null } | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.6,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  return asset ? { uri: asset.uri, mimeType: asset.mimeType ?? null } : null;
}
