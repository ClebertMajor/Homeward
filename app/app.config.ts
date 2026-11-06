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

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: `${APP_DISPLAY_NAME}${nameSuffix}`,
  slug: 'safetyapp',
  scheme: 'safetyapp',
  ios: {
    ...config.ios,
    bundleIdentifier: IOS_BUNDLE_ID,
    deploymentTarget: '18.0',
    supportsTablet: false,
  },
});
