import Constants from 'expo-constants';

/**
 * Single source for the product name at runtime. Never hardcode the name in UI text;
 * use AppInfo.displayName (see CLAUDE.md "Naming").
 */
export const AppInfo = {
  displayName: Constants.expoConfig?.name ?? 'App',
} as const;
