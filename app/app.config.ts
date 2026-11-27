import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Product name is a WORKING NAME and will likely change (see CLAUDE.md "Naming").
 * Change it here (or via APP_DISPLAY_NAME env var at build time) — nowhere else.
 */
const APP_DISPLAY_NAME = process.env.APP_DISPLAY_NAME ?? 'Homeward';

/** Build variant (set per profile in eas.json) so dev/beta builds are labeled on the home screen. */
const VARIANT_SUFFIX: Record<string, string> = { development: ' Dev', preview: ' Beta' };
const nameSuffix = VARIANT_SUFFIX[process.env.APP_VARIANT ?? ''] ?? '';

/**
 * Permanent identifiers: neutral, never contain the product name.
 * TODO(M0): replace ORG before the first TestFlight build. Permanent after release.
 */
const IOS_BUNDLE_ID = process.env.IOS_BUNDLE_ID ?? 'com.ORG.safetyapp';

/** Plain-language permission prompts (CLAUDE.md). Expo Go shows its own text instead. */
const LOCATION_WHEN_IN_USE = `${APP_DISPLAY_NAME} shares your location only with friends who joined your night out, and only while you have sharing on. It's deleted when the night ends.`;
const PHOTOS = `${APP_DISPLAY_NAME} uses a photo you pick as your profile picture. Only your friends and people in your nights out can see it.`;
const LOCATION_ALWAYS = `${APP_DISPLAY_NAME} keeps sharing your location with friends in your night out when your phone is locked, until you stop sharing or the night ends.`;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  plugins: [
    ...(config.plugins ?? []),
    [
      'expo-location',
      {
        locationWhenInUsePermission: LOCATION_WHEN_IN_USE,
        locationAlwaysAndWhenInUsePermission: LOCATION_ALWAYS,
        locationAlwaysPermission: LOCATION_ALWAYS,
        // Background location (M3 dev-build follow-up) will turn this on.
        isIosBackgroundLocationEnabled: false,
      },
    ],
    // Profile photo from the photo library only; no camera or microphone.
    ['expo-image-picker', { photosPermission: PHOTOS, cameraPermission: false, microphonePermission: false }],
  ],
  name: `${APP_DISPLAY_NAME}${nameSuffix}`,
  slug: 'safetyapp',
  scheme: 'safetyapp',
  ios: {
    ...config.ios,
    bundleIdentifier: IOS_BUNDLE_ID,
    deploymentTarget: '18.0',
    supportsTablet: false,
    infoPlist: {
      ...config.ios?.infoPlist,
      // Lets a real build check whether Uber/Lyft are installed (Expo Go ignores this;
      // the app tries the link and falls back to the website instead).
      LSApplicationQueriesSchemes: ['uber', 'lyft'],
    },
  },
});
