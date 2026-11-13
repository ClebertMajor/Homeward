import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type Theme as NavTheme } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import { useColorScheme } from 'react-native';

import { Colors } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/features/auth/auth-provider';
import { LocationSharingProvider } from '@/features/location/location-sharing-provider';
import { useTheme } from '@/hooks/use-theme';

void SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { status } = useAuth();
  const theme = useTheme();

  useEffect(() => {
    if (status !== 'loading') void SplashScreen.hideAsync();
  }, [status]);

  // Each screen is reachable only in the matching auth state; Expo Router
  // redirects automatically when the state changes.
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        headerStyle: { backgroundColor: theme.background },
        headerTintColor: theme.primaryText,
        headerTitleStyle: { color: theme.text },
        headerLargeTitleStyle: { color: theme.text },
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: theme.background },
      }}>
      <Stack.Protected guard={status === 'signedOut'}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'needsProfile'}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'profileError'}>
        <Stack.Screen name="retry" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'needsPassword'}>
        <Stack.Screen name="set-password" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'ready'}>
        <Stack.Screen name="index" options={{ headerShown: true, title: 'Your groups', headerLargeTitle: true }} />
        <Stack.Screen name="groups/[id]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen
          name="groups/new"
          options={{ headerShown: true, title: 'New group', presentation: 'modal' }}
        />
        <Stack.Screen
          name="groups/join"
          options={{ headerShown: true, title: 'Join a group', presentation: 'modal' }}
        />
        <Stack.Screen name="settings" options={{ headerShown: true, title: 'Settings' }} />
        <Stack.Screen name="change-password" options={{ headerShown: true, title: 'Change password' }} />
        <Stack.Screen name="sessions/[id]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen
          name="plans/new"
          options={{ headerShown: true, title: 'Plan a night', presentation: 'modal' }}
        />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const navTheme = useMemo<NavTheme>(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    const c = scheme === 'dark' ? Colors.dark : Colors.light;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: c.primaryText,
        background: c.background,
        card: c.background,
        text: c.text,
        border: c.border,
        notification: c.danger,
      },
    };
  }, [scheme]);

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style="auto" />
      <AuthProvider>
        <LocationSharingProvider>
          <RootNavigator />
        </LocationSharingProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
